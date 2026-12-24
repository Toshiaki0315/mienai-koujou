// 工場の床を Canvas 2D の図形だけで描く。文字は HTML に任せ、ここでは人の頭文字だけを描く。

import { MEMBERS } from '../sim/balance';
import type { MemberId, SpotId } from '../sim/types';
import { MAX_ZOOM } from './camera';
import type { BoardView, Footprints } from './evening';
import { CHAIRS, COLS, footprintPoint, ROWS, SEAT, SPOT, type Point } from './layout';
import type { Cue, Focus, Knot, Pose, Trail } from './script';
import { MEMBER_NAME } from './words';

/** 部署ごとに近い色合い、同じ部署の2人は濃さで分ける。足あとは色だけなので、色覚の違いがあっても見分けられる組にした */
export const MEMBER_COLOR: Readonly<Record<MemberId, string>> = {
  sato: '#c48225',
  takahashi: '#7b4c00',
  tanaka: '#2043a3',
  ito: '#3496ef',
  suzuki: '#811968',
  watanabe: '#d066b1',
};

const COLOR = {
  ink: '#22302f',
  floor: '#e9e6db',
  grid: '#ddd9cb',
  corridor: '#f6f4ec',
  corridorLine: '#cfcab8',
  line: '#dfe3d6',
  office: '#dbe3e8',
  lab: '#e6e0e8',
  meeting: '#e3ddd0',
  wall: '#8d9490',
  desk: '#b9a88a',
  deskTop: '#cdbd9f',
  machine: '#93a09b',
  machineDark: '#6d7a76',
  water: '#8fc3d6',
  hazard: '#e3b23c',
  paper: '#fffdf6',
  ok: '#3f8f6b',
  stuck: '#c8402f',
  lamp: '#f0a51e',
  lampOff: '#b8b3a3',
} as const;

export interface Scene {
  /** 夕方は、みんな帰ったあとなので null */
  poses: Record<MemberId, Pose> | null;
  footprints: Footprints | null;
  boards: readonly BoardView[];
  andon: readonly SpotId[];
  /** 席で使う道具。チャットは画面の色、進み具合表は机の上の紙で示す */
  chat: boolean;
  progress: boolean;
  cues: readonly Cue[];
  /** 助け合いの見せ場。何組かが同時に助け合うこともある */
  focus: Focus | null;
  trails: readonly Trail[];
  knots: readonly Knot[];
  /** 0 から 8 の時刻。動きの調子をとるのに使う */
  time: number;
}

type Ctx = CanvasRenderingContext2D;

export class Floor {
  private readonly ctx: Ctx;
  private readonly background = document.createElement('canvas');
  /** 1マスの大きさ（CSS のピクセル） */
  cell = 1;
  private ratio = 1;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  resize(width: number): void {
    // 見せ場で寄っても、ぼやけない細かさで描いておく
    this.ratio = Math.min(3, (window.devicePixelRatio || 1) * MAX_ZOOM);
    this.cell = width / COLS;
    for (const c of [this.canvas, this.background]) {
      c.width = Math.round(width * this.ratio);
      c.height = Math.round(this.cell * ROWS * this.ratio);
    }
    const ctx = this.background.getContext('2d')!;
    this.useCells(ctx);
    drawRoom(ctx);
  }

  draw(scene: Scene): void {
    // 画面に出た直後は、まだ大きさが決まっていない。決まったときに、もう一度呼ばれる
    if (this.background.width === 0 || this.background.height === 0) return;
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.background, 0, 0);
    this.useCells(ctx);
    if (scene.footprints) drawFootprints(ctx, scene.footprints, this.printSize());
    for (const board of scene.boards) drawBoard(ctx, board, scene.andon.includes(board.spot));
    for (const spot of scene.andon) {
      const ring = scene.cues.find((c) => c.type === 'ring' && c.spot === spot);
      const progress = ring ? (scene.time - ring.from) / (ring.to - ring.from) : null;
      drawAndon(ctx, SPOT[spot], progress, scene.boards.some((b) => b.spot === spot));
    }

    const { poses, focus, trails, knots } = scene;
    const size = this.personSize();
    const drawMembers = (members: readonly MemberId[]) => {
      const people = poses
        ? members.map((m) => ({
            y: poses[m].point.y,
            draw: () => drawPerson(ctx, m, poses[m], gestureOf(m, scene, poses, size), scene.time, size),
          }))
        : [];
      const desks = members.map((m) => ({ y: deskY(m), draw: () => drawDesk(ctx, m, scene) }));
      // 手前のものほど、あとに描く
      for (const item of [...people, ...desks].sort((a, b) => a.y - b.y)) item.draw();
    };

    // 見せ場では、助け合う人と、その席だけを明るく残す
    const isLit = (m: MemberId) => focus?.members.has(m) ?? false;
    if (focus) {
      drawMembers(MEMBERS.filter((m) => !isLit(m)));
      ctx.globalAlpha = focus.amount * 0.3;
      box(ctx, -0.5, -0.5, COLS, ROWS, COLOR.ink);
      ctx.globalAlpha = 1;
      for (const trail of trails) drawTrail(ctx, trail, focus.amount, this.printSize());
    }
    drawMembers(focus ? MEMBERS.filter(isLit) : MEMBERS);
    if (!poses) return;
    for (const knot of knots) drawKnot(ctx, knot, scene.time, size);
    for (const cue of scene.cues) drawMark(ctx, cue, poses, scene.time, size);
  }

  /** 狭い画面でも、人の頭文字が読める大きさを保つ */
  private personSize(): number {
    return Math.max(1, 34 / this.cell);
  }

  private printSize(): number {
    return Math.min(1.35, Math.max(1, 34 / this.cell));
  }

  /** マスの中心が整数になる座標で描けるようにする */
  private useCells(ctx: Ctx): void {
    const scale = this.cell * this.ratio;
    ctx.setTransform(scale, 0, 0, scale, scale / 2, scale / 2);
  }
}

function box(ctx: Ctx, x: number, y: number, w: number, h: number, color: string, radius = 0) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
}

function disc(ctx: Ctx, x: number, y: number, r: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function stroke(ctx: Ctx, points: readonly [number, number][], color: string, width: number) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}

function drawRoom(ctx: Ctx): void {
  box(ctx, -0.5, -0.5, COLS, ROWS, COLOR.floor);
  ctx.strokeStyle = COLOR.grid;
  ctx.lineWidth = 0.02;
  ctx.beginPath();
  for (let x = 0; x < COLS - 1; x++) ctx.rect(x + 0.5, -0.5, 0, ROWS);
  for (let y = 0; y < ROWS - 1; y++) ctx.rect(-0.5, y + 0.5, COLS, 0);
  ctx.stroke();

  box(ctx, -0.5, -0.5, 4.7, 2.5, COLOR.meeting);
  box(ctx, 8.8, -0.5, 6.7, 2.5, COLOR.lab);
  box(ctx, -0.5, 6.35, 7.6, 3.15, COLOR.line);
  box(ctx, 8.8, 6.35, 6.7, 3.15, COLOR.office);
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

const deskY = (member: MemberId) => SEAT[member].y + (SEAT[member].y > 5 ? 0.62 : -0.62);

function drawDesk(ctx: Ctx, member: MemberId, { chat, progress }: Scene): void {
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

function drawBoard(ctx: Ctx, { spot, cards, fades }: BoardView, shared: boolean): void {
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
function drawFootprints(ctx: Ctx, footprints: Footprints, size: number): void {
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

function drawAndon(ctx: Ctx, at: Point, ringing: number | null, shared: boolean): void {
  const x = at.x + (shared ? 0.62 : 0);
  stroke(ctx, [[x, at.y + 0.4], [x, at.y - 0.2]], COLOR.ink, 0.08);
  box(ctx, x - 0.16, at.y - 0.55, 0.32, 0.38, ringing === null ? COLOR.lampOff : COLOR.lamp, 0.08);
  if (ringing === null) return;
  ctx.globalAlpha = 1 - ringing;
  for (const delay of [0, 0.3]) {
    ctx.strokeStyle = COLOR.lamp;
    ctx.lineWidth = 0.09;
    ctx.beginPath();
    ctx.arc(x, at.y - 0.36, 0.3 + Math.max(0, ringing - delay) * 5, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** 助けに行く人が、歩いたところに残す足あと。左右を交互に置く */
function drawTrail(
  ctx: Ctx,
  { member, points }: Trail,
  amount: number,
  size: number,
): void {
  points.forEach(({ x, y }, i) => {
    const next = points[i + 1] ?? points[i - 1] ?? { x: x + 1, y };
    const angle = Math.atan2(next.y - y, next.x - x);
    ctx.save();
    ctx.translate(x, y + 0.35);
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
  const top = y + 0.35 + (above - reach) * size;
  // 歩いて上の列に入るときに飛ばないよう、頭のまわりを回って横へ移る
  const turn = (Math.min(1, Math.max(0, (-0.45 - top) / 0.4)) * Math.PI) / 2;
  return {
    x: side * (0.32 + reach) * Math.sin(turn),
    y: beside + (above - beside) * Math.cos(turn),
  };
}

/** 2人のあいだの、もつれた糸。助け合いが進むほど、ほどけていく */
function drawKnot(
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
  ctx.save();
  ctx.translate(point.x, point.y + 0.35);
  ctx.scale(size, size);
  const { x, y } = markOffset(point, size, 0.33, 1);
  // 横に出すときは、右に立つ助ける人の、さらに外側にする
  ctx.translate(x && x + 0.5 / size + 0.25, y);
  stroke(ctx, points, COLOR.paper, 0.15);
  stroke(ctx, points, COLOR.ink, 0.06);
  ctx.restore();
}

/** 見せ場での身ぶり */
interface Gesture {
  /** 跳ねる高さ */
  hop: number;
  /** 相手と合わせる手。相手の方向と、伸ばした長さ。合わせていなければ null */
  hand: { toward: -1 | 1; length: number } | null;
}

/** 気づいたら小さく跳ね、解けたら2人で跳ねて手を合わせる */
function gestureOf(
  member: MemberId,
  { cues, time }: Scene,
  poses: Record<MemberId, Pose>,
  size: number,
): Gesture {
  for (const cue of cues) {
    const since = time - cue.from;
    if (cue.type === 'alert' && cue.member === member && since < 0.08)
      return { hop: Math.sin((since / 0.08) * Math.PI) * 0.24, hand: null };
    if (cue.type === 'solved' && cue.members.includes(member) && since < 0.24) {
      const other = cue.members.find((m) => m !== member)!;
      const gap = poses[other].point.x - poses[member].point.x;
      // すっと上げて、少しのあいだ合わせたままにする
      const raised = Math.min(1, since / 0.04, (0.24 - since) / 0.05);
      return {
        hop: Math.abs(Math.sin((since / 0.24) * Math.PI * 2)) * 0.2,
        hand: { toward: gap > 0 ? 1 : -1, length: (raised * Math.abs(gap)) / 2 / size },
      };
    }
  }
  return { hop: 0, hand: null };
}

function drawPerson(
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
  ctx.save();
  ctx.translate(point.x, point.y + 0.35);
  ctx.scale(size, size);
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
  ctx.restore();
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
  ctx.save();
  ctx.translate((a!.x + b!.x) / 2, a!.y + 0.35);
  ctx.scale(size, size);
  ctx.translate(0, -0.72);
  ctx.globalAlpha = 1 - progress;
  for (let i = 0; i < 5; i++) {
    const angle = Math.PI * (1.1 + i * 0.2);
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const r = 0.1 + progress * 0.22;
    stroke(ctx, [[c * r, s * r], [c * (r + 0.1), s * (r + 0.1)]], COLOR.lamp, 0.06);
  }
  ctx.restore();
}

/** 頭の上のしるし。「！」と、解けたしるし */
function drawMark(
  ctx: Ctx,
  cue: Cue,
  poses: Record<MemberId, Pose>,
  time: number,
  size: number,
): void {
  if (cue.type !== 'alert' && cue.type !== 'solved' && cue.type !== 'puzzled') return;
  const progress = (time - cue.from) / (cue.to - cue.from);
  // 少し大きく飛び出してから、もとの大きさに落ち着く
  const t = Math.min(1, (time - cue.from) / 0.07) - 1;
  const pop = 1 + 2.7 * t ** 3 + 1.7 * t ** 2;
  const members = cue.type === 'solved' ? cue.members : [cue.member];
  // 「！」は、着いたときに相手の顔に重ならないようにする
  const others = cue.type === 'solved' ? members : MEMBERS;
  if (cue.type === 'solved') drawClap(ctx, members, poses, time - cue.from, size);
  for (const member of members) {
    const { point } = poses[member];
    // 2人の印が重ならないように、横に出すときは外側へ出す
    const isLeft = others.some((m) => {
      const other = poses[m].point;
      return other.x > point.x && other.x - point.x < 2.5 && Math.abs(other.y - point.y) < 1.5;
    });
    const offset = markOffset(point, size, 0.34, isLeft ? -1 : 1);
    ctx.save();
    ctx.translate(point.x, point.y + 0.35);
    ctx.scale(size, size);
    ctx.translate(offset.x, offset.y);
    ctx.scale(pop, pop);
    if (cue.type === 'alert') {
      disc(ctx, 0, 0, 0.34, COLOR.ink);
      disc(ctx, 0, 0, 0.3, COLOR.lamp);
      stroke(ctx, [[0, -0.15], [0, 0.03]], COLOR.ink, 0.1);
      disc(ctx, 0, 0.17, 0.055, COLOR.ink);
    } else if (cue.type === 'puzzled') {
      disc(ctx, 0, 0, 0.34, COLOR.ink);
      disc(ctx, 0, 0, 0.3, COLOR.paper);
      const hook = Array.from({ length: 13 }, (_, i): [number, number] => {
        const angle = Math.PI * (-1 + (i / 12) * 1.35);
        return [Math.cos(angle) * 0.1, -0.08 + Math.sin(angle) * 0.1];
      });
      stroke(ctx, [...hook, [0, 0.07]], COLOR.ink, 0.07);
      disc(ctx, 0, 0.18, 0.05, COLOR.ink);
    } else {
      ctx.globalAlpha = 1 - progress * 0.6;
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        const [c, s] = [Math.cos(angle), Math.sin(angle)];
        // 下には顔があるので、上と横にだけ光らせる
        if (s > 0.5) continue;
        const r = 0.38 + progress * 0.25;
        stroke(ctx, [[c * r, s * r], [c * (r + 0.12), s * (r + 0.12)]], COLOR.ok, 0.06);
      }
      ctx.globalAlpha = 1;
      disc(ctx, 0, 0, 0.3, COLOR.ok);
      stroke(ctx, [[-0.13, 0.01], [-0.03, 0.11], [0.14, -0.1]], COLOR.paper, 0.08);
    }
    ctx.restore();
  }
}
