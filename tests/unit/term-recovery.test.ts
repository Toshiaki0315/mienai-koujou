// うまくいかなかった期のあとでも、立て直せるか（SPEC.md 4.10、6章）

import { expect, test } from 'vitest';
import { createFactory, startNextTerm } from '../../src/sim';
import { SEEDS } from './helpers';
import { expectNear, isOnTime, isSolved, play, rateOf, REPAIR_AND_ANSWER } from './plays';

type Rates = readonly [onTime: number, solved: number];

test.each<[idle: number, back: Rates, after: Rates]>([
  [1, [0.59, 0.725], [0.87, 0.895]],
  [3, [0.265, 0.385], [0.8, 0.89]],
])('%d期を見守るだけで過ごしても、手を打てば、2期で元のように立て直せる', (idle, back, after) => {
  let states = SEEDS.map((seed) => createFactory(seed));
  for (let term = 1; term <= idle; term++) states = states.map((s) => startNextTerm(play(s, {})));
  const measure = (before: Rates, name: string) => {
    const done = states.map((s) => play(s, REPAIR_AND_ANSWER));
    expectNear(rateOf(done, isOnTime), before[0], `${idle}期を見守った、${name}、間に合う`);
    expectNear(rateOf(done, isSolved), before[1], `${idle}期を見守った、${name}、解決`);
    states = done.map(startNextTerm);
    return rateOf(done, isOnTime);
  };
  const first = measure(back, '次の期');
  expect(measure(after, 'その次の期')).toBeGreaterThan(first + 0.15);
});
