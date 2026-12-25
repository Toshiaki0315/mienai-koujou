// 再生の時計。現実の秒を、台本の時刻に進める（SPEC.md 7.4）。
// 結果は先に計算してあるので、速さや飛ばし方は見え方にしか関わらない。

import { BALANCE } from '../sim/balance';
import type { DayScript } from './script';

/** 別のタブから戻ったときなどに、一気に進みすぎないようにする */
const MAX_FRAME_SECONDS = 0.1;

/** 画面を描き直すたびに、前からの秒数を測る */
export class FrameClock {
  private last: number | null = null;

  /** now は requestAnimationFrame から渡される時刻（ミリ秒） */
  measure(now: number): number {
    const seconds = this.last === null ? 0 : (now - this.last) / 1000;
    this.last = now;
    return Math.min(MAX_FRAME_SECONDS, seconds);
  }

  reset(): void {
    this.last = null;
  }
}

export const DAY_END = BALANCE.ticksPerDay;
const SECONDS_PER_HOUR = 3;
/** 助けに行くところは、再生の速さによらずこの秒数で見せる */
export const HELP_SECONDS = 1.5;
/** ふりかえりで考えたことを読める長さ */
export const RETRO_SECONDS = 4;

export type Speed = 1 | 2;

/** time から、現実の seconds 秒だけ進めた時刻。end は、その日の再生を終える時刻 */
export function advance(
  slow: DayScript['slow'],
  time: number,
  seconds: number,
  speed: Speed,
  end: number = DAY_END,
): number {
  let now = time;
  let left = seconds;
  while (left > 0 && now < end) {
    const inside = slow.find((s) => s.from <= now && now < s.to);
    const next = inside?.to ?? Math.min(end, ...slow.map((s) => s.from).filter((f) => f > now));
    const hoursPerSecond = inside
      ? (inside.to - inside.from) / inside.seconds
      : speed / SECONDS_PER_HOUR;
    const needed = (next - now) / hoursPerSecond;
    if (needed > left) return now + left * hoursPerSecond;
    left -= needed;
    now = next;
  }
  return Math.min(now, end);
}
