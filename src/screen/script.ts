// 昼の再生の台本。1日ぶんの動きと合図を先に決め（write-script.ts）、画面は時刻を渡して読むだけにする。
// 時刻の単位は時間。0 が9時台の始まり、8 が17時台の終わり（SPEC.md 7.4）。

import type { MemberId, RetroNote, SpotId } from '../sim/types';
import { besideSeatOf, lengthOf, pointAlong, seatOf, standingPoint, type Point } from './layout';
import { clamp01, easeInOut } from './math';
import {
  boardsWith,
  isInPair,
  lampsWith,
  type HelpPair,
  type Lamp,
  type PlacedBoard,
  type PublicCard,
  type PublicDay,
} from './public-day';
import type { Issue } from './words';

export interface Leg {
  from: number;
  to: number;
  points: readonly Point[];
}

export interface Span {
  from: number;
  to: number;
}

/** 再生の速さによらず、seconds 秒かけて見せるところ */
export interface SlowSpan extends Span {
  seconds: number;
}

/** 見た目の合図。from から to のあいだ出す */
export type Cue = Span &
  (
    | { type: 'speech'; member: MemberId; issue: Issue | null; elsewhere: boolean }
    /** ふりかえりで、全員で考えている */
    | { type: 'retro'; note: RetroNote }
    | { type: 'ring'; member: MemberId; spot: SpotId }
    /** チャットに書き込んだ */
    | { type: 'post'; member: MemberId; issue: Issue }
    /** ボードごとに札が違うのを見て、首をかしげた */
    | { type: 'puzzled'; member: MemberId }
    /** 助けに行く人の頭の上の「！」 */
    | { type: 'alert'; member: MemberId }
    /** 解けたしるし。2人に出す */
    | { type: 'solved'; members: readonly MemberId[] }
  );

export interface CardChange {
  at: number;
  member: MemberId;
  spot: SpotId;
  card: PublicCard;
}

/** あんどんの灯りがつくか、消えた。spot が null なら、その人が鳴らした灯りがすべて消える */
export interface LampChange {
  at: number;
  member: MemberId;
  spot: SpotId | null;
}

export interface RecordLine {
  at: number;
  /** null は朝の操作 */
  tick: number | null;
  text: string;
  /** 操作していない日に、自分たちで動いた */
  selfRun: boolean;
}

export interface DayScript {
  day: number;
  legs: Record<MemberId, Leg[]>;
  start: Record<MemberId, Point>;
  cues: Cue[];
  cardChanges: CardChange[];
  lampChanges: LampChange[];
  records: RecordLine[];
  /** 助けに行くところと、ふりかえり。ここだけゆっくり再生する。重なりはなく、早い順 */
  slow: SlowSpan[];
  /** 助け合い。「！」が出てから、解けたしるしが出るまで。日をまたぐときは、その日の端まで */
  helps: HelpScene[];
  /** 目を向けてほしいところ。助けに行くときと、解けたとき */
  highlights: Highlight[];
  /** 再生を終える時刻。1日の終わりぎわに見せ場があれば、見終わるまで少し延ばす */
  end: number;
}

export interface HelpScene extends Span, HelpPair {
  /** 席を立って歩き出す時刻。前の日から続いていれば null */
  leaveAt: number | null;
  /** 相手の席に着く時刻と、解ける時刻。日をまたぐときは、0より前や8よりあとになる */
  arriveAt: number;
  solvedAt: number;
}

export interface Highlight extends Span {
  pair: HelpPair;
  /** 寄り方の強さ。0 から 1 */
  strength: number;
}

/** 解けたしるしを出しておく長さ */
export const SOLVED_HOURS = 0.4;
/** 寄り始めてから寄り切るまでと、もとに戻るまで */
export const FOCUS_IN = 0.1;
export const FOCUS_OUT = 0.28;
/** 解けたあと、まっすぐになった糸が消えるまで */
const KNOT_GONE = 0.12;
/** 助けに行く人が残す足あとの間隔（マス） */
const TRAIL_STEP = 0.45;

export interface Pose {
  point: Point;
  moving: boolean;
  /** 顔の向き。-1 は左、1 は右、0 は正面 */
  facing: -1 | 0 | 1;
}

const otherOf = ({ helper, owner }: HelpPair, member: MemberId) =>
  member === helper ? owner : helper;

/** 助け合いのあいだ、立ち止まっている人は相手のほうを向く */
function facingPartner(
  script: DayScript,
  member: MemberId,
  { x }: Point,
  time: number,
): Pose['facing'] {
  const help = script.helps.find(
    (h) =>
      isInPair(h, member) &&
      h.from <= time &&
      time < Math.min(h.to, h.solvedAt) + SOLVED_HOURS,
  );
  if (!help) return 0;
  const partner = otherOf(help, member);
  const leg = script.legs[partner].findLast((l) => l.from <= time);
  const partnerX = (leg?.points.at(-1) ?? script.start[partner]).x;
  return partnerX > x ? 1 : partnerX < x ? -1 : 0;
}

export function poseAt(script: DayScript, member: MemberId, time: number): Pose {
  const leg = script.legs[member].findLast((l) => l.from <= time);
  if (!leg || time >= leg.to) {
    const point = leg?.points.at(-1) ?? script.start[member];
    return { point, moving: false, facing: facingPartner(script, member, point, time) };
  }

  const total = lengthOf(leg.points);
  const along = (t: number) => pointAlong(leg.points, easeInOut(t) * total);
  const progress = (time - leg.from) / (leg.to - leg.from);
  const point = along(progress);
  const dx = along(Math.min(1, progress + 0.02)).x - point.x;
  return { point, moving: true, facing: Math.abs(dx) < 0.01 ? 0 : dx > 0 ? 1 : -1 };
}

/** その時刻のボード。書かれたままの内容 */
export function boardsAt(
  view: PublicDay,
  script: DayScript,
  time: number,
): readonly PlacedBoard[] {
  return script.cardChanges
    .filter((change) => change.at <= time)
    .reduce(boardsWith, view.boardsAtStart);
}

/** その時刻に、灯りがついているあんどん */
export const lampsAt = (view: PublicDay, script: DayScript, time: number): readonly Lamp[] =>
  script.lampChanges.filter((change) => change.at <= time).reduce(lampsWith, view.lampsAtStart);

/** 目を向けてほしい人と、その強さ（0 から 1）。何組かが同時に動くこともある。なければ null */
export interface Focus {
  members: ReadonlySet<MemberId>;
  amount: number;
}

export function focusAt(script: DayScript, time: number): Focus | null {
  const shown = script.highlights
    .map(({ from, to, pair, strength }) => {
      const rise = easeInOut(clamp01((time - from) / FOCUS_IN));
      const fall = easeInOut(clamp01((to + FOCUS_OUT - time) / FOCUS_OUT));
      return { pair, amount: strength * Math.min(rise, fall) };
    })
    .filter((h) => h.amount > 0);
  if (!shown.length) return null;
  return {
    members: new Set(shown.flatMap(({ pair }) => [pair.helper, pair.owner])),
    amount: Math.max(...shown.map((h) => h.amount)),
  };
}

export interface Trail {
  member: MemberId;
  points: Point[];
}

/** 助けに行く人が、ここまでに残した足あと。点は歩いた順 */
export function trailsAt(script: DayScript, time: number): Trail[] {
  if (!focusAt(script, time)) return [];
  return script.helps
    .filter((h) => h.leaveAt !== null && h.leaveAt <= time && time <= h.arriveAt + FOCUS_OUT)
    .flatMap(({ helper, leaveAt }) => {
      const leg = script.legs[helper].find((l) => l.from === leaveAt);
      if (!leg) return [];
      const progress = easeInOut(clamp01((time - leg.from) / (leg.to - leg.from)));
      const walked = lengthOf(leg.points) * progress;
      const points = Array.from({ length: Math.floor(walked / TRAIL_STEP) }, (_, i) =>
        pointAlong(leg.points, (i + 0.5) * TRAIL_STEP),
      );
      return [{ member: helper, points }];
    });
}

export interface Knot {
  point: Point;
  progress: number;
}

/** 助け合っている2人のあいだの、もつれた糸。progress が 1 になると、ほどけてまっすぐになる */
export const knotsAt = (script: DayScript, time: number): Knot[] =>
  script.helps
    .filter((h) => h.arriveAt <= time && time < h.solvedAt + KNOT_GONE)
    .flatMap((h) => knotOf(script, h, time) ?? []);

function knotOf(script: DayScript, help: HelpScene, time: number): Knot | null {
  const [a, b] = [besideSeatOf(help.owner, help.helper), seatOf(help.owner)].map(standingPoint);
  // 会に出ているあいだは、2人とも席にいないので出さない
  const isAt = (member: MemberId, { x, y }: Point) => {
    const { point } = poseAt(script, member, time);
    return Math.hypot(point.x - x, point.y - y) < 0.05;
  };
  if (!isAt(help.helper, a!) || !isAt(help.owner, b!)) return null;
  return {
    point: { x: (a!.x + b!.x) / 2, y: a!.y },
    progress: clamp01((time - help.arriveAt) / (help.solvedAt - help.arriveAt)),
  };
}

export const cuesAt = (script: DayScript, time: number) =>
  script.cues.filter((c) => c.from <= time && time < c.to);

/** その時刻に、member が関わっている助け合い。同じ時間のうちなら、始まる前と解けたあとも返す */
export function helpAround(script: DayScript, member: MemberId, time: number) {
  const tick = Math.floor(time);
  const help = script.helps.find(
    (h) =>
      isInPair(h, member) &&
      Math.floor(h.from) <= tick &&
      tick <= Math.floor(h.to),
  );
  if (!help) return null;
  const role: 'helper' | 'owner' = help.helper === member ? 'helper' : 'owner';
  const phase: 'before' | 'during' | 'after' =
    time < help.from ? 'before' : time < help.to ? 'during' : 'after';
  return { role, partner: otherOf(help, member), phase };
}
