// ゲームの用意。SPEC.md 4.1

import { BALANCE, DEPT, forEachMember, MEMBERS, SHARED_SPOTS } from './balance';
import { factoryOf, PLAIN } from './factory';
import { createRng, type Rng } from './rng';
import type { Block, Factory, GameState, MemberId, MemberState, SpotId } from './types';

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

/** 共用の場所ごとに、誰がふだん通るか。全員がふだん通るのは1か所だけ */
function assignHabits(rng: Rng): Record<MemberId, SpotId[]> {
  const everyoneAt = pick(rng, SHARED_SPOTS, 1)[0]!;
  const habits = forEachMember<SpotId[]>(() => []);
  const { few, many, manyChance } = BALANCE.habitPeople;
  for (const spot of SHARED_SPOTS) {
    const people =
      spot === everyoneAt
        ? MEMBERS
        : pick(rng, MEMBERS, rng.next() < manyChance ? many : few);
    for (const member of people) habits[member].push(spot);
  }
  return habits;
}

function createBlocks(rng: Rng, owner: MemberId, cardHours: readonly number[]): Block[] {
  // 解き方を知っているのは、ほかの部署の誰か1人
  const others = MEMBERS.filter((m) => DEPT[m] !== DEPT[owner]);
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
      noticedAt: null,
      rung: false,
      lamps: [],
      told: false,
      unsaid: false,
      overlooked: false,
      notUpdated: false,
      overload: null,
    }));
}

/** 新しいゲーム。同じ seed なら同じ工場になる。factory を渡さなければ、何の場もなく、何も起きない */
export function createGame(seed: number, factory: Factory = PLAIN): GameState {
  const rng = createRng(seed);
  const habits = assignHabits(rng);
  const lighter = factory === PLAIN ? 0 : BALANCE.challenge.lighterHours;
  const members = forEachMember<MemberState>((member) => ({
    cardsDone: 0,
    trust: factory.challenge === 'quiet' ? BALANCE.challenge.quietTrust : BALANCE.trust.start,
    cardHours: Array.from(
      { length: BALANCE.cardsPerMember },
      () => wholeBetween(rng, BALANCE.cardHours) - lighter,
    ),
    progress: 0,
    debt: 0,
    habits: habits[member],
    knows: [],
  }));
  const blocks = MEMBERS.flatMap((member) => createBlocks(rng, member, members[member].cardHours));
  return {
    seed,
    term: 1,
    earlier: [],
    factory: structuredClone(factory),
    day: 1,
    morningLimit: BALANCE.morningLimit,
    tools: {
      kanban: factory.kanban.map((spot) => ({
        spot,
        placedOn: 1,
        freshness:
          factory.challenge === 'unread'
            ? BALANCE.challenge.unreadFreshness
            : BALANCE.kanban.freshStart,
        cards: forEachMember(() => null),
      })),
      andon: factory.andon.map((spot) => ({ spot })),
      standup: factory.standup,
      evening: factory.evening,
      chat: factory.chat ? { attention: BALANCE.chat.attentionStart } : null,
      progress: factory.progress,
      retro: false,
    },
    members,
    blocks,
    history: [],
    helps: [],
    rng: rng.state(),
  };
}

/** その番号の工場を、課題と2週目の出来事を付けて用意する。画面から遊ぶときに使う */
export const createFactory = (seed: number): GameState =>
  createGame(seed, factoryOf(createGame(seed)));
