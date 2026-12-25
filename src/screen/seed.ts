// 工場の番号（SPEC.md 7.7）

/** でたらめに選ぶ番号の範囲。研修で伝えやすいように、3けたまでにする */
const MAX_SEED = 999;

/**
 * アドレスの ?seed= で指定した工場の番号。研修で、全員が同じ工場を遊ぶときに使う。
 * 口で伝えたり、書きとめたりするので、1以上の整数だけを番号とみなす。ほかは、指定がないのと同じ
 */
export function seedIn(search: string): number | null {
  const seed = Number(new URLSearchParams(search).get('seed'));
  return Number.isSafeInteger(seed) && seed >= 1 ? seed : null;
}

/** でたらめに選んだ工場の番号。except とは違うものにする */
export function pickSeed(except?: number): number {
  const seeds = Array.from({ length: MAX_SEED }, (_, i) => i + 1).filter((s) => s !== except);
  return seeds[Math.floor(Math.random() * seeds.length)]!;
}
