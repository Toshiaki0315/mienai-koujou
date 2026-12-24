import { describe, expect, test } from 'vitest';
import { createGame } from '../../src/sim';
import { MEMBERS, SHARED_SPOTS } from '../../src/sim/balance';
import { SEEDS } from './helpers';

describe('ゲームの用意', () => {
  test.each([1, 2, 3])('seed %i は、何度作っても同じ工場になる', (seed) => {
    expect(createGame(seed)).toEqual(createGame(seed));
  });

  test('カードは1人5枚で、8、9、10時間のどれか', () => {
    const hours = SEEDS.flatMap((s) => MEMBERS.map((m) => createGame(s).members[m].cardHours));
    expect(hours.every((h) => h.length === 5)).toBe(true);
    expect([...new Set(hours.flat())].sort((a, b) => a - b)).toEqual([8, 9, 10]);
  });

  test('詰まりは1人3件。別々のカードの20%から80%で起き、解ける人は本人以外', () => {
    for (const seed of SEEDS) {
      const { blocks, members } = createGame(seed);
      for (const m of MEMBERS) {
        const mine = blocks.filter((b) => b.owner === m);
        expect(new Set(mine.map((b) => b.card)).size).toBe(3);
        for (const b of mine) {
          const position = b.at / members[m].cardHours[b.card]!;
          expect(position).toBeGreaterThanOrEqual(0.2);
          expect(position).toBeLessThanOrEqual(0.8);
          expect(b.needs).not.toBe(m);
        }
      }
    }
  });

  test('3人ともふだん通る場所は1か所だけ。残りの2か所は1人か2人', () => {
    for (const seed of SEEDS) {
      const { members } = createGame(seed);
      const people = SHARED_SPOTS.map(
        (spot) => MEMBERS.filter((m) => members[m].habits.includes(spot)).length,
      );
      expect(people.filter((n) => n === 3)).toHaveLength(1);
      expect(Math.min(...people)).toBeGreaterThanOrEqual(1);
    }
  });
});
