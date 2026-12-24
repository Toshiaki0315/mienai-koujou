// 見せ場で、床に寄る（SPEC.md 7.4 の助け合いの瞬間）。単位はマス

import { COLS, ROWS } from './layout';
import type { HelpPair } from './public-day';
import { focusAt, poseAt, type DayScript } from './script';

/** 左上が left, top で、床を scale 倍に見せる */
export interface Camera {
  left: number;
  top: number;
  scale: number;
}

export const WIDE: Camera = { left: 0, top: 0, scale: 1 };
/** いちばん寄ったときの倍率 */
export const MAX_ZOOM = 1.4;
/** 2人のまわりに残す広さ */
const MARGIN = 5;
/** 寄り方をならす幅。歩く速さがそのまま出ると、近づいた瞬間に急に寄って見える */
const SMOOTHING = [-0.06, -0.04, -0.02, 0, 0.02, 0.04, 0.06];

/** 2人が入る倍率 */
function fitAt(script: DayScript, { helper, owner }: HelpPair, time: number): number {
  const a = poseAt(script, helper, time).point;
  const b = poseAt(script, owner, time).point;
  const fit = Math.min(COLS / (Math.abs(a.x - b.x) + MARGIN), ROWS / (Math.abs(a.y - b.y) + MARGIN));
  return Math.min(MAX_ZOOM, Math.max(1, fit));
}

/** 2人が必ず画面に入る範囲で寄る。離れているあいだは引き、近づくほど寄る */
export function cameraAt(script: DayScript, time: number): Camera {
  const focus = focusAt(script, time);
  if (!focus) return WIDE;
  const a = poseAt(script, focus.helper, time).point;
  const b = poseAt(script, focus.owner, time).point;
  const close =
    SMOOTHING.reduce((sum, shift) => sum + fitAt(script, focus, time + shift), 0) / SMOOTHING.length;
  const scale = 1 + (close - 1) * focus.amount;
  // 床の外が見えないところで止める。マスの中心が整数なので、0.5 ずらす
  const start = (middle: number, size: number) =>
    Math.min(size - size / scale, Math.max(0, middle + 0.5 - size / scale / 2));
  return { left: start((a.x + b.x) / 2, COLS), top: start((a.y + b.y) / 2, ROWS), scale };
}
