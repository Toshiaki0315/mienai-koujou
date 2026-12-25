// 床の絵のうち、動かないもの。部屋、壁、設備、場を置ける場所の目印

import { box, disc, stroke, type Ctx } from './brush';
import { COLOR } from './colors';
import { CHAIRS, COLS, ROOM, ROWS, SPOT, type Rect } from './layout';

export function drawRoom(ctx: Ctx): void {
  const room = ({ x, y, w, h }: Rect, color: string) => box(ctx, x, y, w, h, color);
  box(ctx, -0.5, -0.5, COLS, ROWS, COLOR.floor);
  ctx.strokeStyle = COLOR.grid;
  ctx.lineWidth = 0.02;
  ctx.beginPath();
  for (let x = 0; x < COLS - 1; x++) ctx.rect(x + 0.5, -0.5, 0, ROWS);
  for (let y = 0; y < ROWS - 1; y++) ctx.rect(-0.5, y + 0.5, COLS, 0);
  ctx.stroke();

  room(ROOM.meeting, COLOR.meeting);
  room(ROOM.lab, COLOR.lab);
  room(ROOM.line, COLOR.line);
  room(ROOM.itdesk, COLOR.office);
  box(ctx, -0.5, 4.5, COLS, 1.4, COLOR.corridor);
  ctx.setLineDash([0.35, 0.3]);
  for (const y of [4.5, 5.9]) stroke(ctx, [[-0.5, y], [15.5, y]], COLOR.corridorLine, 0.05);
  ctx.setLineDash([]);

  // 上の列の部屋の壁。出入りするところだけ開ける
  const wall = (points: [number, number][]) => stroke(ctx, points, COLOR.wall, 0.1);
  wall([[-0.5, 2], [2.9, 2]]);
  wall([[4.2, 2], [4.2, -0.5]]);
  wall([[8.8, -0.5], [8.8, 2], [9.4, 2]]);
  wall([[13, 2], [15.5, 2]]);

  // 製造ラインの安全線、コンベヤー、機械
  stroke(ctx, [[-0.5, 6.4], [7.1, 6.4], [7.1, 9.5]], COLOR.hazard, 0.08);
  box(ctx, 3.3, 9, 3.6, 0.42, COLOR.machineDark, 0.1);
  for (let x = 3.55; x < 6.8; x += 0.42) disc(ctx, x, 9.21, 0.11, COLOR.machine);
  box(ctx, 6.1, 8.1, 0.75, 0.95, COLOR.machine, 0.08);
  box(ctx, 6.22, 8.24, 0.5, 0.3, COLOR.machineDark, 0.04);

  // 情シス席脇のサーバー棚
  box(ctx, 14.75, 7.2, 0.6, 1.9, COLOR.machineDark, 0.06);
  for (let y = 7.32; y < 8.8; y += 0.34) {
    box(ctx, 14.83, y, 0.44, 0.2, COLOR.machine, 0.03);
    disc(ctx, 15.16, y + 0.1, 0.04, COLOR.paper);
  }

  // 検査台と顕微鏡
  box(ctx, 14.75, -0.1, 0.6, 1.85, COLOR.desk, 0.06);
  box(ctx, 14.88, 0.7, 0.34, 0.12, COLOR.ink, 0.03);
  stroke(ctx, [[15.12, 0.68], [15.12, 0.4], [14.95, 0.28]], COLOR.ink, 0.08);

  // 会議室の机といす
  for (const { x, y } of CHAIRS) disc(ctx, x, y, 0.17, COLOR.wall);
  box(ctx, -0.32, 0.72, 2.04, 0.68, COLOR.desk, 0.14);
  box(ctx, -0.32, 0.72, 2.04, 0.56, COLOR.deskTop, 0.14);

  // 入口の扉、通路の植木、給茶機
  box(ctx, -0.5, 2.6, 0.14, 1.3, COLOR.machineDark);
  box(ctx, -0.36, 2.7, 0.06, 1.1, COLOR.water);
  box(ctx, 8.05, 3.05, 0.4, 0.34, COLOR.desk, 0.06);
  for (const [x, y] of [[8.1, 2.85], [8.4, 2.85], [8.25, 2.65]] as const)
    disc(ctx, x, y, 0.2, '#7d9c78');
  box(ctx, 14.8, 2.55, 0.55, 0.95, COLOR.paper, 0.08);
  box(ctx, 14.88, 2.63, 0.39, 0.32, COLOR.water, 0.05);
  box(ctx, 14.98, 3.1, 0.19, 0.2, COLOR.machineDark, 0.03);

  // 場を置ける場所の目印
  ctx.setLineDash([0.12, 0.1]);
  ctx.strokeStyle = COLOR.wall;
  ctx.lineWidth = 0.035;
  for (const { x, y } of Object.values(SPOT)) {
    ctx.beginPath();
    ctx.roundRect(x - 0.45, y - 0.4, 0.9, 0.8, 0.1);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}
