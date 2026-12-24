import { describe, expect, test } from 'vitest';
import { createGame } from '../../src/sim';
import { DEPT, MEMBERS, SHARED_SPOTS } from '../../src/sim/balance';
import { SEEDS } from './helpers';

describe('ゲームの用意', () => {
  test.each([1, 2, 3])('seed %i は、何度作っても同じ工場になる', (seed) => {
    expect(createGame(seed)).toEqual(createGame(seed));
  });

  test('各部署に2人ずつ。カードは1人3枚で、13から16時間のどれか', () => {
    for (const dept of ['line', 'it', 'qa'])
      expect(MEMBERS.filter((m) => DEPT[m] === dept)).toHaveLength(2);
    const hours = SEEDS.flatMap((s) => MEMBERS.map((m) => createGame(s).members[m].cardHours));
    expect(hours.every((h) => h.length === 3)).toBe(true);
    expect([...new Set(hours.flat())].sort((a, b) => a - b)).toEqual([13, 14, 15, 16]);
  });

  test('詰まりは1人3件。別々のカードの20%から80%で起き、解ける人は別の部署の誰か1人', () => {
    for (const seed of SEEDS) {
      const { blocks, members } = createGame(seed);
      for (const m of MEMBERS) {
        const mine = blocks.filter((b) => b.owner === m);
        expect(new Set(mine.map((b) => b.card)).size).toBe(3);
        for (const b of mine) {
          const position = b.at / members[m].cardHours[b.card]!;
          expect(position).toBeGreaterThanOrEqual(0.2);
          expect(position).toBeLessThanOrEqual(0.8);
          expect(DEPT[b.needs]).not.toBe(DEPT[m]);
        }
      }
    }
  });

  test('全員がふだん通る場所は1か所だけ。残りの2か所は2人か4人', () => {
    for (const seed of SEEDS) {
      const { members } = createGame(seed);
      const people = SHARED_SPOTS.map(
        (spot) => MEMBERS.filter((m) => members[m].habits.includes(spot)).length,
      );
      expect(people.filter((n) => n === 6)).toHaveLength(1);
      expect(people.every((n) => [2, 4, 6].includes(n))).toBe(true);
    }
  });
});
