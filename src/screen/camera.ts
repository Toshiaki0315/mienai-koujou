// 見せ場で、床に寄る（SPEC.md 7.4 の助け合いの瞬間）。単位はマス

import { COLS, ROWS } from './layout';
import { clamp01, easeInOut } from './math';
import { FOCUS_IN, FOCUS_OUT, focusAt, poseAt, type DayScript } from './script';

/** 左上が left, top で、床を scale 倍に見せる */
export interface Camera {
  left: number;
  top: number;
  scale: number;
}

export const WIDE: Camera = { left: 0, top: 0, scale: 1 };
/** いちばん寄ったときの倍率 */
export const MAX_ZOOM = 1.4;
/** 助け合う人のまわりに残す広さ */
const MARGIN = 5;
/** 寄り方をならす幅。歩く速さがそのまま出ると、近づいた瞬間に急に寄って見える */
const SMOOTHING = [-0.06, -0.04, -0.02, 0, 0.02, 0.04, 0.06];

/** 床の上の四角い枠 */
interface Frame {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const blend = (a: Frame, b: Frame, amount: number): Frame => ({
  left: a.left + (b.left - a.left) * amount,
  right: a.right + (b.right - a.right) * amount,
  top: a.top + (b.top - a.top) * amount,
  bottom: a.bottom + (b.bottom - a.bottom) * amount,
});

const around = (a: Frame, b: Frame): Frame => ({
  left: Math.min(a.left, b.left),
  right: Math.max(a.right, b.right),
  top: Math.min(a.top, b.top),
  bottom: Math.max(a.bottom, b.bottom),
});

/** 助け合う組と、枠に入れる強さ。ほかの組が動き出す少し前から、枠を広げはじめる */
function weightsAt(script: DayScript, time: number) {
  return script.highlights
    .map(({ from, to, pair }) => {
      const rise = clamp01((time - from + FOCUS_IN) / FOCUS_IN);
      const fall = clamp01((to + FOCUS_OUT - time) / FOCUS_OUT);
      return { pair, weight: easeInOut(Math.min(rise, fall)) };
    })
    .filter((w) => w.weight > 0)
    .sort((a, b) => b.weight - a.weight);
}

/** 助け合う人がみんな入る枠。組が増えるときも減るときも、少しずつ変わる */
function frameAt(script: DayScript, weights: ReturnType<typeof weightsAt>, time: number): Frame {
  const frames = weights.map(({ pair }) => {
    const [a, b] = [pair.helper, pair.owner].map((m) => poseAt(script, m, time).point);
    const [p, q] = [a!, b!].map(({ x, y }) => ({ left: x, right: x, top: y, bottom: y }));
    return around(p!, q!);
  });
  const strongest = weights[0]!.weight;
  return frames.reduce((all, frame, i) =>
    blend(all, around(all, frame), weights[i]!.weight / strongest),
  );
}

/** 枠の中の人が、全員入る倍率 */
function fitOf({ left, right, top, bottom }: Frame): number {
  const fit = Math.min(COLS / (right - left + MARGIN), ROWS / (bottom - top + MARGIN));
  return Math.min(MAX_ZOOM, Math.max(1, fit));
}

/** 助け合う人が必ず画面に入る範囲で寄る。離れているあいだは引き、近づくほど寄る */
export function cameraAt(script: DayScript, time: number): Camera {
  const focus = focusAt(script, time);
  if (!focus) return WIDE;
  const weights = weightsAt(script, time);
  const { left, right, top, bottom } = frameAt(script, weights, time);
  const [x, y] = [(left + right) / 2, (top + bottom) / 2];
  const close =
    SMOOTHING.reduce((sum, shift) => sum + fitOf(frameAt(script, weights, time + shift)), 0) /
    SMOOTHING.length;
  const scale = 1 + (close - 1) * focus.amount;
  // 床の外が見えないところで止める。マスの中心が整数なので、0.5 ずらす
  const start = (middle: number, size: number) =>
    Math.min(size - size / scale, Math.max(0, middle + 0.5 - size / scale / 2));
  return { left: start(x, COLS), top: start(y, ROWS), scale };
}
