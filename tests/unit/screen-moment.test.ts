// 助け合いの瞬間の見せ方（SPEC.md 7.4）

import { describe, expect, test } from 'vitest';
import { BALANCE, MEMBERS } from '../../src/sim/balance';
import type { DayLog, MemberId } from '../../src/sim/types';
import { cameraAt, MAX_ZOOM, WIDE } from '../../src/screen/camera';
import { besideSeatOf, COLS, ROWS, SEAT, standingPoint, type Point } from '../../src/screen/layout';
import { advance, DAY_END, HELP_SECONDS } from '../../src/screen/playback';
import { publicDay } from '../../src/screen/public-day';
import {
  cuesAt,
  focusAt,
  knotsAt,
  poseAt,
  trailsAt,
  type DayScript,
} from '../../src/screen/script';
import { writeScript } from '../../src/screen/write-script';
import { PLAYERS, playThrough } from '../acceptance/players';
import { CROWDED, playActions } from './helpers';

const GAMES = [PLAYERS.facilitator, PLAYERS.everything, PLAYERS.mover, PLAYERS.kanbanOnly].flatMap(
  (player) => [1, 2, 3, 4, 5, 6].map((seed) => playThrough(player, seed)),
).concat(Object.values(CROWDED).flatMap((a) => [1, 2, 3].map((seed) => playActions(seed, a))));
const PLAYED: { log: DayLog; script: DayScript; meetings: { from: number; to: number }[] }[][] = GAMES.map((state) =>
  state.history.map((log) => {
    const view = publicDay(state, log.day);
    // 会やふりかえりで、席を離れているあいだ
    const meetings = view.hours.flatMap(({ meeting, voice }, tick) =>
      meeting ? [{ from: tick, to: tick + 0.8 }] : voice ? [{ from: tick, to: tick + 0.91 }] : [],
    );
    return { log, script: writeScript(view), meetings };
  }),
);
const DAYS = PLAYED.flat();
/** その日に「！」が出た助け合い */
const DEPARTURES = DAYS.flatMap(({ script }) =>
  script.helps.flatMap((help) =>
    help.leaveAt === null ? [] : [{ script, help, leaveAt: help.leaveAt }],
  ),
);
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
/** その2人のあいだにある糸 */
const knotOf = (script: DayScript, { helper, owner }: { helper: MemberId; owner: MemberId }, time: number) => {
  const [a, b] = [helper, owner].map((m) => poseAt(script, m, time).point);
  const middle = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
  return knotsAt(script, time).find((k) => Math.abs(k.point.x - middle.x) < 0.1 && Math.abs(k.point.y - middle.y) < 1);
};
const times = (script: DayScript, step: number) =>
  Array.from({ length: Math.floor(script.end / step) + 1 }, (_, i) => i * step);

describe('助けに行くところ', () => {
  test('「！」が出てから一拍おき、立ち止まって相手のほうを見てから歩き出す', () => {
    expect(DEPARTURES.length).toBeGreaterThan(100);
    for (const { script, help, leaveAt } of DEPARTURES) {
      const alert = script.cues.find(
        (c) => c.type === 'alert' && c.from === help.from && c.member === help.helper,
      );
      expect(alert).toMatchObject({ member: help.helper });
      expect(leaveAt - help.from).toBeGreaterThan(0.049);
      const before = poseAt(script, help.helper, leaveAt - 0.001);
      expect(before.moving).toBe(false);
      expect(distance(before.point, poseAt(script, help.helper, help.from + 0.001).point)).toBe(0);
      expect(poseAt(script, help.helper, leaveAt + 0.05).moving).toBe(true);
    }
  });

  test('ゆっくりになるのは、歩き出してから着くまで。速さによらず、ちょうど1.5秒', () => {
    let alone = 0;
    for (const { script, help, leaveAt } of DEPARTURES) {
      const span = script.slow.find((s) => s.from <= leaveAt && help.arriveAt <= s.to)!;
      expect(span).toBeDefined();
      const { point } = poseAt(script, help.helper, help.arriveAt);
      expect(distance(point, standingPoint(besideSeatOf(help.owner, help.helper)))).toBeLessThan(1e-9);
      // 何組かが重なって動くときは、まとめて1つのゆっくりにする
      if (script.helps.some((h) => h !== help && h.leaveAt! < span.to && h.arriveAt > span.from))
        continue;
      alone++;
      for (const speed of [1, 2] as const)
        expect(advance(script.slow, leaveAt, HELP_SECONDS, speed, script.end)).toBeCloseTo(help.arriveAt);
    }
    expect(alone).toBeGreaterThan(100);
    for (const { script } of DAYS)
      script.slow.slice(1).forEach(({ from }, i) => {
        expect(from).toBeGreaterThanOrEqual(script.slow[i]!.to);
      });
  });

  test('あんどんで知ったときは、鳴る前に「！」を出さない', () => {
    let heard = 0;
    for (const { log, script } of DAYS)
      log.ticks.forEach(({ events }, tick) => {
        const departure = events.find((e) => e.type === 'help_started');
        if (!departure || !events.some((e) => e.type === 'andon_rung')) return;
        const inTick = <T extends { from: number }>(c: T) => Math.floor(c.from) === tick;
        const alert = script.cues.find((c) => c.type === 'alert' && inTick(c))!;
        for (const ring of script.cues.filter((c) => c.type === 'ring' && inTick(c))) {
          heard++;
          expect(ring.from).toBeLessThan(alert.from);
        }
      });
    expect(heard).toBeGreaterThan(5);
  });

  test('足あとは、助けに行く人の道だけに、歩いた分だけ残る', () => {
    for (const { script, help, leaveAt } of DEPARTURES) {
      const trailOf = (time: number) =>
        trailsAt(script, time).find((t) => t.member === help.helper);
      expect(trailOf(leaveAt - 0.01)?.points ?? []).toHaveLength(0);
      const half = trailOf((leaveAt + help.arriveAt) / 2)!;
      const all = trailOf(help.arriveAt)!;
      for (const { member } of trailsAt(script, help.arriveAt))
        expect(script.helps.some((h) => h.helper === member)).toBe(true);
      expect(all.points.length).toBeGreaterThan(half.points.length);
      expect(all.points.slice(0, half.points.length)).toEqual(half.points);
    }
  });
});

describe('助け合いのあいだ', () => {
  test('2人は向き合う。関わらない人は正面を向く', () => {
    for (const { script, help } of DEPARTURES) {
      const time = help.arriveAt + 0.01;
      const [helper, owner] = [help.helper, help.owner].map((m) => poseAt(script, m, time));
      expect(helper!.facing).toBe(Math.sign(owner!.point.x - helper!.point.x));
      expect(owner!.facing).toBe(-helper!.facing);
      for (const other of MEMBERS) {
        if (script.helps.some((h) => h.helper === other || h.owner === other)) continue;
        const pose = poseAt(script, other, time);
        if (!pose.moving) expect(pose.facing).toBe(0);
      }
    }
  });

  test('糸は、着いたときにもつれていて、戻ることなくほどけ、解けた瞬間にまっすぐになる', () => {
    for (const { script, meetings } of DAYS)
      for (const help of script.helps) {
        let before = 0;
        for (const time of times(script, 0.05)) {
          if (time < help.arriveAt || time >= help.solvedAt) continue;
          // 糸は、助け合っている組の数だけある。2人のあいだに出るので、近いものを選ぶ
          const knot = knotOf(script, help, time);
          if (!knot) {
            // 糸が消えるのは、会に出ていて、2人が席にいないあいだだけ
            const seat = SEAT[help.owner];
            expect(distance(poseAt(script, help.owner, time).point, seat)).toBeGreaterThan(0);
            expect(meetings.some(({ from, to }) => from <= time && time < to)).toBe(true);
            continue;
          }
          const { progress } = knot;
          expect(progress).toBeGreaterThanOrEqual(before);
          expect(progress).toBeLessThan(1);
          before = progress;
        }
      }
    for (const { script } of DAYS)
      for (const cue of script.cues)
        if (cue.type === 'solved')
          expect(knotsAt(script, cue.from + 0.001).some((k) => k.progress === 1)).toBe(true);
  });

  test('日をまたいでも、糸のほどけ具合は続きから始まる', () => {
    let carried = 0;
    for (const game of PLAYED)
      game.slice(1).forEach(({ script }, i) => {
        for (const today of script.helps.filter((h) => h.leaveAt === null)) {
          carried++;
          const yesterday = knotOf(game[i]!.script, today, DAY_END)!;
          expect(knotOf(script, today, 0)!.progress).toBeCloseTo(yesterday.progress, 6);
        }
      });
    expect(carried).toBeGreaterThan(20);
  });
});

describe('寄り方', () => {
  test('見せ場のほかでは、床の全体を見せる', () => {
    for (const { log, script } of DAYS) {
      const moments = log.ticks.flatMap((t) => t.events).filter(
        (e) => e.type === 'help_started' || (e.type === 'solved' && e.by === 'help'),
      );
      expect(script.highlights).toHaveLength(moments.length);
      for (const time of times(script, 0.1)) {
        if (focusAt(script, time)) continue;
        expect(cameraAt(script, time)).toEqual(WIDE);
        expect(trailsAt(script, time)).toEqual([]);
      }
    }
  });

  test('2人は必ず画面の中にいて、床の外は見えない', () => {
    for (const { script } of DAYS)
      for (const { from, to, pair } of script.highlights)
        for (let time = from; time < to + 0.3; time += 0.02) {
          const { left, top, scale } = cameraAt(script, time);
          expect(scale).toBeGreaterThanOrEqual(1);
          expect(scale).toBeLessThanOrEqual(MAX_ZOOM + 1e-9);
          for (const [start, size] of [[left, COLS], [top, ROWS]] as const) {
            expect(start).toBeGreaterThanOrEqual(0);
            expect(start + size / scale).toBeLessThanOrEqual(size + 1e-9);
          }
          if (time > to) continue;
          for (const m of [pair.helper, pair.owner]) {
            const { x, y } = poseAt(script, m, time).point;
            expect(x + 0.5).toBeGreaterThan(left);
            expect(x + 0.5).toBeLessThan(left + COLS / scale);
            expect(y + 0.5).toBeGreaterThan(top);
            expect(y + 0.5).toBeLessThan(top + ROWS / scale);
          }
        }
  });

  test('寄りは、途中で飛ばない', () => {
    for (const { script } of DAYS.slice(0, 60)) {
      let before = cameraAt(script, 0);
      for (const time of times(script, 0.002)) {
        const now = cameraAt(script, time);
        // ゆっくり再生のあいだは、0.002 がおよそ1コマ（1/60秒）にあたる
        expect(Math.abs(now.scale - before.scale)).toBeLessThan(0.02);
        expect(Math.hypot(now.left - before.left, now.top - before.top)).toBeLessThan(0.5);
        before = now;
      }
    }
  });
});

describe('1日の終わり', () => {
  test('終わりぎわに助け合いがなければ、ちょうど17時台の終わりで夕方になる', () => {
    for (const { log, script } of DAYS) {
      const late = log.ticks[BALANCE.ticksPerDay - 1]!.events.some(
        (e) => e.type === 'help_started' || (e.type === 'solved' && e.by === 'help'),
      );
      if (!late) expect(script.end).toBe(DAY_END);
      expect(script.end).toBeLessThan(DAY_END + 0.3);
    }
  });

  test('17時台の助け合いも、着いたところや手を合わせるところまで見てから夕方になる', () => {
    let late = 0;
    for (const { script } of DAYS) {
      for (const { to } of script.highlights) expect(script.end - to).toBeGreaterThan(0.27);
      if (script.end > DAY_END) late++;
      expect(focusAt(script, script.end)).toBeNull();
      expect(cuesAt(script, script.end)).toEqual([]);
    }
    expect(late).toBeGreaterThan(20);
  });

  test('余韻のあいだに、新しい記録や札の書き換えは起きない', () => {
    for (const { script } of DAYS)
      for (const { at } of [...script.records, ...script.cardChanges]) expect(at).toBeLessThan(DAY_END);
  });
});
