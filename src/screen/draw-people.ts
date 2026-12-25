// 床の絵のうち、人と、人のまわりに出るもの。身ぶり、頭の上のしるし、もつれた糸、歩いた足あと

import { MEMBERS } from '../sim/balance';
import type { MemberId } from '../sim/types';
import { atFeet, box, disc, FOOT, stroke, type Ctx } from './brush';
import { COLOR, MEMBER_COLOR } from './colors';
import type { Scene } from './floor';
import type { Point } from './layout';
import { clamp01 } from './math';
import type { Cue, Knot, Pose, Trail } from './script';
import { MEMBER_NAME } from './words';

/** 助けに行く人が、歩いたところに残す足あと。左右を交互に置く */
export function drawTrail(
  ctx: Ctx,
  { member, points }: Trail,
  amount: number,
  size: number,
): void {
  points.forEach(({ x, y }, i) => {
    const next = points[i + 1] ?? points[i - 1] ?? { x: x + 1, y };
    const angle = Math.atan2(next.y - y, next.x - x);
    ctx.save();
    ctx.translate(x, y + FOOT);
    ctx.rotate(angle);
    ctx.scale(size, size);
    ctx.globalAlpha = amount * 0.9;
    ctx.beginPath();
    ctx.ellipse(0, i % 2 ? 0.09 : -0.09, 0.12, 0.065, 0, 0, Math.PI * 2);
    // 暗くした床でも見えるように、明るい縁を付ける
    ctx.strokeStyle = COLOR.paper;
    ctx.lineWidth = 0.05;
    ctx.stroke();
    ctx.fillStyle = MEMBER_COLOR[member];
    ctx.fill();
    ctx.restore();
  });
}

/**
 * 頭の上に出すものの中心。上の列では床からはみ出すことがあるので、そのときは顔の横に出す。
 * 位置は、足もとを原点に、人の大きさを1とした座標で返す
 */
function markOffset({ y }: Point, size: number, reach: number, side: -1 | 1): Point {
  const above = -1.42;
  const beside = -0.66;
  const top = y + FOOT + (above - reach) * size;
  // 歩いて上の列に入るときに飛ばないよう、頭のまわりを回って横へ移る
  const turn = (clamp01((-0.45 - top) / 0.4) * Math.PI) / 2;
  return {
    x: side * (0.32 + reach) * Math.sin(turn),
    y: beside + (above - beside) * Math.cos(turn),
  };
}

/** 2人のあいだの、もつれた糸。助け合いが進むほど、ほどけていく */
export function drawKnot(
  ctx: Ctx,
  { point, progress }: Knot,
  time: number,
  size: number,
): void {
  const tangled = (1 - progress) ** 0.8;
  const points = Array.from({ length: 121 }, (_, i): [number, number] => {
    const t = i / 120;
    const swell = Math.sin(Math.PI * t) * tangled;
    const turn = t * Math.PI * 2;
    return [
      (t - 0.5) * (1.1 - tangled * 0.3) + swell * 0.3 * Math.sin(turn * 3 + time),
      swell * 0.27 * Math.cos(turn * 3 + time * 1.5) * (1 + 0.35 * Math.sin(turn * 2)),
    ];
  });
  const { x, y } = markOffset(point, size, 0.33, 1);
  atFeet(ctx, point, size, () => {
    // 横に出すときは、右に立つ助ける人の、さらに外側にする
    ctx.translate(x && x + 0.5 / size + 0.25, y);
    stroke(ctx, points, COLOR.paper, 0.15);
    stroke(ctx, points, COLOR.ink, 0.06);
  });
}

/** 見せ場での身ぶり */
interface Gesture {
  /** 跳ねる高さ */
  hop: number;
  /** 相手と合わせる手。相手の方向と、伸ばした長さ。合わせていなければ null */
  hand: { toward: -1 | 1; length: number } | null;
}

/** 気づいたら小さく跳ね、解けたら2人で跳ねて手を合わせる */
export function gestureOf(
  member: MemberId,
  { cues, time }: Pick<Scene, 'cues' | 'time'>,
  poses: Record<MemberId, Pose>,
  size: number,
): Gesture {
  for (const cue of cues) {
    const since = time - cue.from;
    if (cue.type === 'alert' && cue.member === member && since < 0.08)
      return { hop: Math.sin((since / 0.08) * Math.PI) * 0.24, hand: null };
    if (cue.type === 'solved' && cue.members.includes(member) && since < 0.24) {
      const hop = Math.abs(Math.sin((since / 0.24) * Math.PI * 2)) * 0.2;
      // 相手が出張先にいるときは、手を合わせない
      const other = cue.members.find((m) => m !== member);
      if (!other) return { hop, hand: null };
      const gap = poses[other].point.x - poses[member].point.x;
      // すっと上げて、少しのあいだ合わせたままにする
      const raised = Math.min(1, since / 0.04, (0.24 - since) / 0.05);
      return {
        hop,
        hand: { toward: gap > 0 ? 1 : -1, length: (raised * Math.abs(gap)) / 2 / size },
      };
    }
  }
  return { hop: 0, hand: null };
}

export function drawPerson(
  ctx: Ctx,
  member: MemberId,
  { point, moving, facing }: Pose,
  { hop, hand }: Gesture,
  time: number,
  size: number,
): void {
  // 席での小さな揺れは、止まっているかどうかに関係なく、全員まったく同じにする
  const phase = MEMBERS.indexOf(member) * 0.9;
  const bob = moving ? Math.abs(Math.sin(time * 38)) * 0.09 : Math.sin(time * 5 + phase) * 0.012;
  atFeet(ctx, point, size, () => {
    ctx.fillStyle = 'rgb(34 48 47 / 0.2)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.32, 0.11, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, -bob - hop);
    if (moving) {
      const step = Math.sin(time * 38) * 0.1;
      stroke(ctx, [[-0.1, -0.12], [-0.1 + step, -0.02]], COLOR.ink, 0.1);
      stroke(ctx, [[0.1, -0.12], [0.1 - step, -0.02]], COLOR.ink, 0.1);
    }
    if (hand) {
      const end: [number, number] = [hand.toward * Math.max(0.2, hand.length), -0.62];
      stroke(ctx, [[hand.toward * 0.2, -0.38], end], COLOR.ink, 0.17);
      stroke(ctx, [[hand.toward * 0.2, -0.38], end], MEMBER_COLOR[member], 0.12);
    }
    box(ctx, -0.29, -0.55, 0.58, 0.5, MEMBER_COLOR[member], 0.17);
    disc(ctx, 0, -0.72, 0.235, COLOR.ink);
    disc(ctx, 0, -0.72, 0.2, COLOR.paper);
    for (const side of [-1, 1]) disc(ctx, side * 0.075 + facing * 0.07, -0.71, 0.03, COLOR.ink);

    // 小さな座標のままだと文字がつぶれるので、大きく描いて縮める
    ctx.scale(0.01, 0.01);
    ctx.fillStyle = '#fff';
    ctx.font = '700 36px system-ui, "Hiragino Sans", "Yu Gothic UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(MEMBER_NAME[member][0]!, 0, -29);
  });
}

/** 中心から外へ向かう短い線 */
function drawRay(ctx: Ctx, angle: number, from: number, length: number, color: string): void {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const to = from + length;
  stroke(ctx, [[c * from, s * from], [c * to, s * to]], color, 0.06);
}

/** 手を合わせたところに出る、小さな火花 */
function drawClap(
  ctx: Ctx,
  members: readonly MemberId[],
  poses: Record<MemberId, Pose>,
  since: number,
  size: number,
): void {
  const progress = (since - 0.04) / 0.14;
  if (progress <= 0 || progress >= 1) return;
  const [a, b] = members.map((m) => poses[m].point);
  atFeet(ctx, { x: (a!.x + b!.x) / 2, y: a!.y }, size, () => {
    ctx.translate(0, -0.72);
    ctx.globalAlpha = 1 - progress;
    for (let i = 0; i < 5; i++)
      drawRay(ctx, Math.PI * (1.1 + i * 0.2), 0.1 + progress * 0.22, 0.1, COLOR.lamp);
  });
}

/** 頭の上に出すしるし。まわりに何もない座標で、中心を原点に描く。progress は、出してからの進み */
const SIGN = {
  /** 助けに行く人の「！」 */
  alert(ctx: Ctx): void {
    disc(ctx, 0, 0, 0.34, COLOR.ink);
    disc(ctx, 0, 0, 0.3, COLOR.lamp);
    stroke(ctx, [[0, -0.15], [0, 0.03]], COLOR.ink, 0.1);
    disc(ctx, 0, 0.17, 0.055, COLOR.ink);
  },
  /** 札の食い違いに迷った人の「？」 */
  puzzled(ctx: Ctx): void {
    disc(ctx, 0, 0, 0.34, COLOR.ink);
    disc(ctx, 0, 0, 0.3, COLOR.paper);
    const hook = Array.from({ length: 13 }, (_, i): [number, number] => {
      const angle = Math.PI * (-1 + (i / 12) * 1.35);
      return [Math.cos(angle) * 0.1, -0.08 + Math.sin(angle) * 0.1];
    });
    stroke(ctx, [...hook, [0, 0.07]], COLOR.ink, 0.07);
    disc(ctx, 0, 0.18, 0.05, COLOR.ink);
  },
  /** 解けたしるし */
  solved(ctx: Ctx, progress: number): void {
    ctx.globalAlpha = 1 - progress * 0.6;
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      // 下には顔があるので、上と横にだけ光らせる
      if (Math.sin(angle) <= 0.5) drawRay(ctx, angle, 0.38 + progress * 0.25, 0.12, COLOR.ok);
    }
    ctx.globalAlpha = 1;
    disc(ctx, 0, 0, 0.3, COLOR.ok);
    stroke(ctx, [[-0.13, 0.01], [-0.03, 0.11], [0.14, -0.1]], COLOR.paper, 0.08);
  },
};

/** 合図のうち、頭の上に出すしるしを描く */
export function drawMark(
  ctx: Ctx,
  cue: Cue,
  poses: Record<MemberId, Pose>,
  time: number,
  size: number,
  calm: boolean,
): void {
  if (cue.type !== 'alert' && cue.type !== 'solved' && cue.type !== 'puzzled') return;
  const progress = calm ? 0 : (time - cue.from) / (cue.to - cue.from);
  // 少し大きく飛び出してから、もとの大きさに落ち着く
  const t = calm ? 0 : Math.min(1, (time - cue.from) / 0.07) - 1;
  const pop = 1 + 2.7 * t ** 3 + 1.7 * t ** 2;
  const members = cue.type === 'solved' ? cue.members : [cue.member];
  // 「！」は、着いたときに相手の顔に重ならないようにする
  const others = cue.type === 'solved' ? members : MEMBERS;
  if (cue.type === 'solved' && members.length > 1 && !calm)
    drawClap(ctx, members, poses, time - cue.from, size);
  for (const member of members) {
    const { point } = poses[member];
    // 2人の印が重ならないように、横に出すときは外側へ出す
    const isLeft = others.some((m) => {
      const other = poses[m].point;
      return other.x > point.x && other.x - point.x < 2.5 && Math.abs(other.y - point.y) < 1.5;
    });
    const offset = markOffset(point, size, 0.34, isLeft ? -1 : 1);
    atFeet(ctx, point, size, () => {
      ctx.translate(offset.x, offset.y);
      ctx.scale(pop, pop);
      SIGN[cue.type](ctx, progress);
    });
  }
}
