// 種から同じ並びを返す乱数（mulberry32）。状態は 1 つの整数なので GameState に入れて保存できる。
// src/sim/ では Math.random を使わず、必ずこれを使う。

export interface Rng {
  /** 0 以上 1 未満 */
  next(): number;
  /** 次の状態。GameState に書き戻す */
  state(): number;
}

export function createRng(seed: number): Rng {
  let s = seed | 0;
  return {
    next() {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    state: () => s,
  };
}
