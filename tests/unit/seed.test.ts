// 工場の番号（SPEC.md 7.7）

import { describe, expect, test } from 'vitest';
import { pickSeed, seedIn } from '../../src/screen/seed';

describe('工場の番号', () => {
  test.each([
    ['?seed=1', 1],
    ['?seed=42', 42],
    ['?seed=1000', 1000],
    ['?lang=ja&seed=7', 7],
  ])('%s なら、その番号の工場', (search, seed) => {
    expect(seedIn(search)).toBe(seed);
  });

  test.each(['', '?seed=', '?seed=0', '?seed=-5', '?seed=1.5', '?seed=abc', '?seed=1e30', '?seed=Infinity'])(
    '「%s」は、番号を書かなかったときと同じ',
    (search) => {
      expect(seedIn(search)).toBeNull();
    },
  );

  test('でたらめに選ぶ番号は1から999。すぐ前と同じ番号にはならない', () => {
    for (let i = 0; i < 3000; i++) {
      const seed = pickSeed(500);
      expect(seedIn(`?seed=${seed}`)).toBe(seed);
      expect(seed).toBeLessThanOrEqual(999);
      expect(seed).not.toBe(500);
    }
  });
});
