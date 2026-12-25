// 工場ごとの事情。はじめに抱えている課題と、2週目に起きる出来事（SPEC.md 4.8、4.9）

import { BALANCE, MEMBERS, SHARED_SPOTS } from './balance';
import { createRng, type Rng } from './rng';
import type { ChallengeId, Factory, GameState, Incident, MemberId, SpotId } from './types';

/** 事情を決める乱数を、ゲームの乱数と分ける印。人の通り道や仕事の量は、事情があってもなくても同じ */
const FACTORY_STREAM = 0x2545f491;

const CHALLENGES: readonly ChallengeId[] = ['empty', 'unread', 'scattered', 'noisy', 'quiet'];

/** 何の場もなく、何も起きない工場。遊び方ごとの差を測るときの基準にする */
export const PLAIN: Factory = {
  challenge: 'empty',
  kanban: [],
  andon: [],
  standup: false,
  evening: false,
  chat: false,
  progress: false,
  incident: null,
};

export const oneOf = <T>(rng: Rng, items: readonly T[]): T =>
  items[Math.floor(rng.next() * items.length)]!;

function shuffled<T>(rng: Rng, items: readonly T[]): T[] {
  const rest = [...items];
  return items.map(() => rest.splice(Math.floor(rng.next() * rest.length), 1)[0]!);
}

/** はじめに置いてある場 */
function startingTools(rng: Rng, challenge: ChallengeId): Omit<Factory, 'challenge' | 'incident'> {
  const { kanban, andon, standup, evening, chat, progress } = PLAIN;
  const nothing = { kanban, andon, standup, evening, chat, progress };
  switch (challenge) {
    case 'empty':
      return nothing;
    case 'unread':
      return { ...nothing, kanban: ['meeting'] };
    case 'scattered':
      return { ...nothing, kanban: shuffled(rng, SHARED_SPOTS) };
    case 'noisy':
      return { ...nothing, andon: [...SHARED_SPOTS] };
    case 'quiet':
      return { ...nothing, standup: true };
  }
}

/** 全員がふだん通る場所。どの工場にも1か所だけある */
export const everyoneSpot = ({ members }: GameState): SpotId =>
  SHARED_SPOTS.find((spot) => MEMBERS.every((m) => members[m].habits.includes(spot)))!;

export function chooseIncident(rng: Rng, state: GameState): Incident {
  const type = oneOf(rng, ['detour', 'trip', 'novelty'] as const);
  if (type === 'novelty') return { type };
  const { day, tripDays } = BALANCE.incident;
  if (type === 'trip') return { type, member: oneOf(rng, MEMBERS), until: day + tripDays - 1 };
  const from = everyoneSpot(state);
  return { type, from, to: oneOf(rng, SHARED_SPOTS.filter((s) => s !== from)) };
}

/** その番号の工場が抱えている事情。plain は、同じ番号の、事情のない工場 */
export function factoryOf(plain: GameState): Factory {
  const rng = createRng(plain.seed ^ FACTORY_STREAM);
  const challenge = oneOf(rng, CHALLENGES);
  return { challenge, ...startingTools(rng, challenge), incident: chooseIncident(rng, plain) };
}

/** 2週目の月曜の朝に、人の通り道を変える */
export function startIncident(state: GameState): void {
  const { incident } = state.factory;
  if (incident?.type !== 'detour' || state.day !== BALANCE.incident.day) return;
  changePath(state, incident.from, incident.to);
}

/** 全員が、from を通るのをやめて、to を通るようになる */
export function changePath(state: GameState, from: SpotId, to: SpotId): void {
  for (const m of MEMBERS) {
    const rest = state.members[m].habits.filter((spot) => spot !== from && spot !== to);
    state.members[m].habits = [...rest, to];
  }
}

/** 自分の詰まりに気づくまでの時間。新しい品種が加わると、慣れない分だけ遅くなる */
export function noticeHoursOf({ day, factory: { incident } }: GameState, member: MemberId): number {
  const isNew = incident?.type === 'novelty' && day >= BALANCE.incident.day;
  return BALANCE.noticeHours[member] + (isNew ? BALANCE.incident.noveltyHours : 0);
}

/** 出張していて、今日は工場にいないか */
export function isAway(
  { day, factory: { incident } }: Pick<GameState, 'day' | 'factory'>,
  member: MemberId,
): boolean {
  if (incident?.type !== 'trip' || incident.member !== member) return false;
  return BALANCE.incident.day <= day && day <= incident.until;
}

export const presentMembers = (state: GameState) => MEMBERS.filter((m) => !isAway(state, m));
