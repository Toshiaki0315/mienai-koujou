// 工場の床を Canvas 2D の図形だけで描く。文字は HTML に任せ、ここでは人の頭文字だけを描く。

import { isHeardByAll, MEMBERS } from '../sim/balance';
import type { MemberId, SpotId } from '../sim/types';
import { box, type Ctx } from './brush';
import { MAX_ZOOM } from './camera';
import { COLOR } from './colors';
import { drawKnot, drawMark, drawPerson, drawTrail, gestureOf } from './draw-people';
import { drawRoom } from './draw-room';
import {
  deskY,
  drawAndon,
  drawBoard,
  drawDesk,
  drawFootprints,
  drawSound,
  lampPoint,
} from './draw-things';
import type { BoardView, Footprints } from './evening';
import { COLS, ROWS } from './layout';
import type { Lamp } from './public-day';
import type { Cue, Focus, Knot, Pose, Trail } from './script';

export interface Scene {
  /** 夕方は、みんな帰ったあとなので null */
  poses: Record<MemberId, Pose> | null;
  footprints: Footprints | null;
  boards: readonly BoardView[];
  andon: readonly SpotId[];
  /** 鳴ったあと、灯りがついたままのもの */
  lamps: readonly Lamp[];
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

  /** calm なら、揺れたり、跳ねたり、広がったりさせない。どこにいて、何が起きたかは、同じように見せる */
  draw(scene: Scene, calm = false): void {
    // 画面に出た直後は、まだ大きさが決まっていない。決まったときに、もう一度呼ばれる
    if (this.background.width === 0 || this.background.height === 0) return;
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.background, 0, 0);
    this.useCells(ctx);
    if (scene.footprints) drawFootprints(ctx, scene.footprints, this.printSize());
    const andons = scene.andon.map((spot) => ({
      spot,
      at: lampPoint(spot, scene.boards.some((b) => b.spot === spot)),
      ring: scene.cues.find((c) => c.type === 'ring' && c.spot === spot),
    }));
    for (const { spot, at, ring } of andons)
      if (ring) drawSound(ctx, spot, at, (scene.time - ring.from) / (ring.to - ring.from), calm);
    for (const board of scene.boards) drawBoard(ctx, board, scene.andon.includes(board.spot));
    for (const { spot, at, ring } of andons)
      drawAndon(ctx, at, Boolean(ring) || scene.lamps.some((l) => l.spot === spot), isHeardByAll(spot));

    const { poses, focus, trails, knots } = scene;
    const size = this.personSize();
    const beat = calm ? 0 : scene.time;
    const gesture = (m: MemberId, all: Record<MemberId, Pose>) => {
      const { hop, hand } = gestureOf(m, scene, all, size);
      return { hop: calm ? 0 : hop, hand };
    };
    const drawMembers = (members: readonly MemberId[]) => {
      const people = poses
        ? members.map((m) => ({
            y: poses[m].point.y,
            draw: () => drawPerson(ctx, m, poses[m], gesture(m, poses), beat, size),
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
    for (const knot of knots) drawKnot(ctx, knot, beat, size);
    for (const cue of scene.cues) drawMark(ctx, cue, poses, scene.time, size, calm);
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
