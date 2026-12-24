// 動きをなめらかにする小さな計算

export const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

/** ゆっくり始まり、ゆっくり終わる。0 から 1 を、0 から 1 に写す */
export const easeInOut = (t: number) => t * t * (3 - 2 * t);
