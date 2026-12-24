import { expect, test } from 'vitest';
import { createRng } from '../../src/sim/rng';

test('同じ種なら同じ並び。途中の状態から続けても同じ', () => {
  const a = createRng(42);
  const first = [a.next(), a.next(), a.next()];
  const resumed = createRng(a.state());
  const b = createRng(42);
  expect([b.next(), b.next(), b.next()]).toEqual(first);
  expect(resumed.next()).toBe(a.next());
  expect(first.every((x) => x >= 0 && x < 1)).toBe(true);
});
