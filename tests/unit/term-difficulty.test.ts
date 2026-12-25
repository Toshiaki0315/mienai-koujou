// 続けて遊んでも、手を打つ意味が残るか（SPEC.md 6章）

import { expect, test } from 'vitest';
import { createFactory, startNextTerm } from '../../src/sim';
import { SEEDS } from './helpers';
import { expectNear, isOnTime, isSolved, play, rateOf, REPAIR, REPAIR_AND_ANSWER, type Plan } from './plays';

type Rates = readonly [onTime: number, solved: number];

/** 間に合う割合と、課題を解決できる割合。SPEC.md 6章の表と同じ、200の工場で測った */
const MEASURED: readonly { term: number; idle: Rates; repaired: Rates; answered: Rates }[] = [
  { term: 2, idle: [0.44, 0.42], repaired: [0.715, 0.555], answered: [0.85, 0.835] },
  { term: 3, idle: [0.495, 0.43], repaired: [0.755, 0.715], answered: [0.885, 0.935] },
  { term: 4, idle: [0.505, 0.485], repaired: [0.82, 0.755], answered: [0.895, 0.945] },
];

test('前の期のままでは半分ほどしか間に合わず、手を打つほどうまくいく。期を重ねても変わらない', () => {
  let states = SEEDS.map((seed) => play(createFactory(seed), REPAIR_AND_ANSWER));
  for (const { term, idle, repaired, answered } of MEASURED) {
    const starts = states.map(startNextTerm);
    const measure = (plan: Plan, before: Rates, name: string): Rates => {
      states = starts.map((s) => play(s, plan));
      const rates = [rateOf(states, isOnTime), rateOf(states, isSolved)] as const;
      expectNear(rates[0], before[0], `第${term}期、${name}、間に合う`);
      expectNear(rates[1], before[1], `第${term}期、${name}、解決`);
      return rates;
    };
    const all = [
      measure({}, idle, '見守る'),
      measure(REPAIR, repaired, '直す'),
      // 次の期には、いちばんよく手を打った工場で進む
      measure(REPAIR_AND_ANSWER, answered, '直して応える'),
    ];
    for (const kind of [0, 1] as const) {
      const rates = all.map((r) => r[kind]);
      expect(rates).toEqual([...rates].sort((a, b) => a - b));
    }
  }
});
