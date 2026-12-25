// 床の絵のうち、机と置いた場、夕方の足あと

import { MEMBERS } from '../sim/balance';
import type { MemberId, SpotId } from '../sim/types';
import { box, disc, stroke, type Ctx } from './brush';
import { COLOR, MEMBER_COLOR } from './colors';
import type { BoardView, Footprints } from './evening';
import type { Scene } from './floor';
import { footprintPoint, heardArea, SEAT, SPOT, type Point } from './layout';

export const deskY = (member: MemberId) => SEAT[member].y + (SEAT[member].y > 5 ? 0.62 : -0.62);

export function drawDesk(ctx: Ctx, member: MemberId, { chat, progress }: Pick<Scene, 'chat' | 'progress'>): void {
  const { x } = SEAT[member];
  const y = deskY(member);
  box(ctx, x - 0.75, y - 0.2, 1.5, 0.52, COLOR.desk, 0.07);
  box(ctx, x - 0.75, y - 0.2, 1.5, 0.4, COLOR.deskTop, 0.07);
  box(ctx, x + 0.2, y - 0.14, 0.42, 0.24, COLOR.paper, 0.03);
  box(ctx, x - 0.6, y - 0.12, 0.6, 0.1, COLOR.ink, 0.03);
  if (chat) box(ctx, x - 0.55, y - 0.1, 0.5, 0.06, COLOR.lamp, 0.02);
  if (progress) {
    // 予定の線まで、目盛りが並んだ表
    box(ctx, x + 0.2, y - 0.14, 0.42, 0.24, COLOR.paper, 0.03);
    for (let i = 0; i < 4; i++)
      box(ctx, x + 0.25 + i * 0.085, y - 0.01 - i * 0.025, 0.055, 0.08 + i * 0.025, COLOR.ok);
  }
}

export function drawBoard(ctx: Ctx, { spot, cards, fades }: BoardView, shared: boolean): void {
  const at = SPOT[spot];
  const x = at.x - (shared ? 0.2 : 0);
  stroke(ctx, [[x - 0.38, at.y - 0.3], [x - 0.38, at.y + 0.42]], COLOR.ink, 0.07);
  stroke(ctx, [[x + 0.38, at.y - 0.3], [x + 0.38, at.y + 0.42]], COLOR.ink, 0.07);
  box(ctx, x - 0.56, at.y - 0.5, 1.12, 0.7, COLOR.ink, 0.06);
  box(ctx, x - 0.51, at.y - 0.45, 1.02, 0.6, COLOR.paper, 0.04);
  // 部署ごとに1列、同じ部署の2人は上下に並べる
  MEMBERS.forEach((m, i) => {
    const card = cards[m];
    const left = x - 0.45 + Math.floor(i / 2) * 0.315;
    const top = at.y - 0.42 + (i % 2) * 0.28;
    box(ctx, left, top, 0.27, 0.06, MEMBER_COLOR[m]);
    if (!card) return;
    ctx.globalAlpha = 1 - fades[m] * 0.65;
    box(ctx, left, top + 0.07, 0.27, 0.17, COLOR[card.status], 0.03);
    ctx.globalAlpha = 1;
  });
}

/** 通った回数だけ、その人の色の足あとを、場所の前に並べる */
export function drawFootprints(ctx: Ctx, footprints: Footprints, size: number): void {
  for (const [spot, counts] of Object.entries(footprints) as [SpotId, Footprints[SpotId]][])
    for (const m of MEMBERS)
      for (let nth = 0; nth < counts[m]; nth++) {
        const { x, y } = footprintPoint(spot, m, nth);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(size, size);
        ctx.fillStyle = MEMBER_COLOR[m];
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(side * 0.075, side * 0.035 - 0.035, 0.055, 0.085, 0, 0, Math.PI * 2);
          ctx.ellipse(side * 0.075, side * 0.035 + 0.085, 0.043, 0.04, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
}

/**
 * あんどんの音。聞こえる広さ（工場じゅうか、その部屋の中）をうすく照らし、輪をその中だけに広げる。
 * ringing は、鳴り始めてから鳴り終わるまで（0 から 1）。calm なら、輪は動かさず、広さを枠で示す
 */
export function drawSound(ctx: Ctx, spot: SpotId, from: Point, ringing: number, calm: boolean): void {
  const { x, y, w, h } = heardArea(spot);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const strength = calm ? 0.7 : 1 - ringing;
  ctx.globalAlpha = strength * 0.22;
  box(ctx, x, y, w, h, COLOR.lamp);
  ctx.globalAlpha = strength;
  ctx.strokeStyle = COLOR.lamp;
  if (calm) {
    ctx.lineWidth = 0.2;
    ctx.strokeRect(x, y, w, h);
  } else {
    ctx.lineWidth = 0.09;
    // いちばん遠い隅まで届かせる
    const reach = Math.hypot(Math.max(from.x - x, x + w - from.x), Math.max(from.y - y, y + h - from.y));
    for (const delay of [0, 0.3]) {
      ctx.beginPath();
      ctx.arc(from.x, from.y, 0.3 + Math.max(0, ringing - delay) * reach, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** あんどんの灯りの位置。同じ場所にかんばんがあれば、その横に立てる */
export const lampPoint = (spot: SpotId, hasBoard: boolean): Point => ({
  x: SPOT[spot].x + (hasBoard ? 0.62 : 0),
  y: SPOT[spot].y - 0.36,
});

/** あんどん。鳴っているあいだと、鳴ったあと解けるまで、灯りがつく。横の線の数で、工場じゅうに聞こえるものを見分ける */
export function drawAndon(ctx: Ctx, { x, y }: Point, isOn: boolean, isLoud: boolean): void {
  if (isOn) {
    ctx.globalAlpha = 0.28;
    disc(ctx, x, y, 0.46, COLOR.lamp);
    ctx.globalAlpha = 1;
  }
  stroke(ctx, [[x, y + 0.76], [x, y + 0.16]], COLOR.ink, 0.08);
  box(ctx, x - 0.16, y - 0.19, 0.32, 0.38, isOn ? COLOR.lamp : COLOR.lampOff, 0.08);
  ctx.strokeStyle = COLOR.ink;
  ctx.lineWidth = 0.05;
  for (const radius of isLoud ? [0.28, 0.4] : [0.28]) {
    ctx.beginPath();
    ctx.arc(x, y, radius, -0.7, 0.7);
    ctx.stroke();
  }
}
