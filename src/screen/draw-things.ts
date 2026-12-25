// 床の絵のうち、机と置いた場、夕方の足あと

import { MEMBERS } from '../sim/balance';
import type { MemberId, SpotId } from '../sim/types';
import { box, disc, stroke, type Ctx } from './brush';
import { COLOR, MEMBER_COLOR } from './colors';
import type { BoardView, Footprints } from './evening';
import type { Scene } from './floor';
import { footprintPoint, SEAT, SPOT, type Point } from './layout';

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

/** 音の輪が広がる大きさ（マス）。工場じゅうに聞こえるか、そばの人にだけ聞こえるか */
const RING_SIZE = { loud: 15, near: 2.6 };

/** あんどん。ringing は、鳴り始めてから鳴り終わるまで（0 から 1）。鳴ったあとも、解けるまで灯りがつく */
export function drawAndon(
  ctx: Ctx,
  at: Point,
  { ringing, isLit, isLoud, hasBoard }: {
    ringing: number | null;
    isLit: boolean;
    isLoud: boolean;
    hasBoard: boolean;
  },
): void {
  const x = at.x + (hasBoard ? 0.62 : 0);
  const isOn = isLit || ringing !== null;
  if (isOn) {
    ctx.globalAlpha = 0.28;
    disc(ctx, x, at.y - 0.36, 0.46, COLOR.lamp);
    ctx.globalAlpha = 1;
  }
  stroke(ctx, [[x, at.y + 0.4], [x, at.y - 0.2]], COLOR.ink, 0.08);
  box(ctx, x - 0.16, at.y - 0.55, 0.32, 0.38, isOn ? COLOR.lamp : COLOR.lampOff, 0.08);
  if (ringing === null) return;
  ctx.globalAlpha = 1 - ringing;
  for (const delay of [0, 0.3]) {
    ctx.strokeStyle = COLOR.lamp;
    ctx.lineWidth = 0.09;
    ctx.beginPath();
    const size = RING_SIZE[isLoud ? 'loud' : 'near'];
    ctx.arc(x, at.y - 0.36, 0.3 + Math.max(0, ringing - delay) * size, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
