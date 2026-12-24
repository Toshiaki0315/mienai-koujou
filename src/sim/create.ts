// ゲームの用意。SPEC.md 4.1

import { BALANCE, MEMBERS, SHARED_SPOTS } from './balance';
import { createRng, type Rng } from './rng';
import type { Block, GameState, MemberId, MemberState, SpotId } from './types';

const between = (rng: Rng, range: { min: number; max: number }) =>
  range.min + rng.next() * (range.max - range.min);

const wholeBetween = (rng: Rng, range: { min: number; max: number }) =>
  range.min + Math.floor(rng.next() * (range.max - range.min + 1));

/** items から重複なく count 個を選ぶ */
function pick<T>(rng: Rng, items: readonly T[], count: number): T[] {
  const rest = [...items];
  return Array.from({ length: count }, () => {
    const [chosen] = rest.splice(Math.floor(rng.next() * rest.length), 1);
    return chosen!;
  });
}

export const forEachMember = <T>(make: (member: MemberId) => T): Record<MemberId, T> => ({
  sato: make('sato'),
  tanaka: make('tanaka'),
  suzuki: make('suzuki'),
});

/** 共用の場所ごとに、誰がふだん通るか。全員がふだん通るのは1か所だけ */
function assignHabits(rng: Rng): Record<MemberId, SpotId[]> {
  const everyoneAt = pick(rng, SHARED_SPOTS, 1)[0]!;
  const habits = forEachMember<SpotId[]>(() => []);
  for (const spot of SHARED_SPOTS) {
    const people =
      spot === everyoneAt
        ? MEMBERS
        : pick(rng, MEMBERS, rng.next() < BALANCE.habitOfTwoChance ? 2 : 1);
    for (const member of people) habits[member].push(spot);
  }
  return habits;
}

function createBlocks(rng: Rng, owner: MemberId, cardHours: readonly number[]): Block[] {
  const others = MEMBERS.filter((m) => m !== owner);
  return pick(rng, [...cardHours.keys()], BALANCE.blocksPerMember)
    .sort((a, b) => a - b)
    .map((card, i) => ({
      id: `${owner}-${i + 1}`,
      owner,
      needs: pick(rng, others, 1)[0]!,
      status: 'future',
      startedAt: null,
      solvedAt: null,
      solvedBy: null,
      card,
      at: cardHours[card]! * between(rng, BALANCE.blockPosition),
      stuckHours: 0,
      noticed: false,
      rung: false,
      unsaid: false,
      overlooked: false,
      notUpdated: false,
      overload: null,
    }));
}

/** 新しいゲーム。同じ seed なら同じ工場になる */
export function createGame(seed: number): GameState {
  const rng = createRng(seed);
  const habits = assignHabits(rng);
  const members = forEachMember<MemberState>((member) => ({
    cardsDone: 0,
    trust: BALANCE.trust.start,
    cardHours: Array.from({ length: BALANCE.cardsPerMember }, () =>
      wholeBetween(rng, BALANCE.cardHours),
    ),
    progress: 0,
    debt: 0,
    habits: habits[member],
    knows: [],
  }));
  const blocks = MEMBERS.flatMap((member) => createBlocks(rng, member, members[member].cardHours));
  return {
    seed,
    day: 1,
    tools: {
      kanban: [],
      andon: [],
      standup: false,
      evening: false,
      chat: null,
      progress: false,
    },
    members,
    blocks,
    history: [],
    helps: [],
    rng: rng.state(),
  };
}
