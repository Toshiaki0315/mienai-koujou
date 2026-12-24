// 床の絵を描く小さな道具。単位はマス

import type { Point } from './layout';

export type Ctx = CanvasRenderingContext2D;

/** 人が立つ点から、足もとまで */
export const FOOT = 0.35;

export function box(ctx: Ctx, x: number, y: number, w: number, h: number, color: string, radius = 0) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
}

export function disc(ctx: Ctx, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

export function stroke(ctx: Ctx, points: readonly [number, number][], color: string, width: number) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

/** 足もとを原点に、人の大きさを1とした座標で描く */
export function atFeet(ctx: Ctx, { x, y }: Point, size: number, draw: () => void): void {
  ctx.save();
  ctx.translate(x, y + FOOT);
  ctx.scale(size, size);
  draw();
  ctx.restore();
}
