// 手順2。席を離れて歩き、通りがかったボードに書き、読む（SPEC.md 4.3、4.5）

import { BALANCE, MEMBERS, OWN_SPOT, SHARED_SPOTS } from './balance';
import { isAway } from './factory';
import { isOnBoard, isWrittenOn } from './hidden';
import {
  chance,
  helpOf,
  isAt,
  knows,
  learn,
  leavesToOther,
  noticedBlockOf,
  sayOk,
  speakUp,
  writeCard,
  type Hour,
} from './hour';
import { loseTime } from './overhead';
import { honestyOf } from './trust';
import type { Board, GameState, MemberId, SpotId } from './types';

/** 通ったかを、この順に決める。並びを変えると、同じ番号の工場でも結果が変わる */
const ALL_SPOTS: readonly SpotId[] = [
  ...SHARED_SPOTS,
  ...new Set(Object.values(OWN_SPOT)),
  'meeting',
];

function passChance(state: GameState, member: MemberId, spot: SpotId): number {
  const { habit, notHabit, meeting, othersDesk } = BALANCE.passChance;
  if (spot === 'meeting') return meeting;
  if (!SHARED_SPOTS.includes(spot)) return othersDesk;
  return state.members[member].habits.includes(spot) ? habit : notHabit;
}

/** ボードの前で自分の札を更新する */
function updateOwnCard(hour: Hour, board: Board, member: MemberId): void {
  const { state, rng } = hour;
  const block = noticedBlockOf(state, member);
  // もうどれかのボードに書いてあるなら、隠すかどうかは迷わない。
  // ただし、別のボードに書いたのなら、それで伝わったと思い、ここには書かないことがある
  if (block && isOnBoard(state.tools, block)) {
    if (!leavesToOther(hour, board, block)) writeCard(hour, board, member, block);
    return;
  }
  const tells =
    block && !hour.keptQuiet.has(member) && chance(rng, honestyOf(state.members[member].trust));
  if (tells) {
    speakUp(block);
    writeCard(hour, board, member, block);
  } else {
    sayOk(hour, member);
    writeCard(hour, board, member, null);
  }
}

/**
 * 札を1枚読む。同じ日に、別のボードで違うことが書かれた札を見ていたら迷う。
 * 自分が一緒に解いた詰まりなら、もう解けたと知っているので迷わない。迷えば true
 */
function readCard(hour: Hour, board: Board, viewer: MemberId, about: MemberId): boolean {
  const card = board.cards[about];
  if (!card || about === viewer) return false;
  const { state } = hour;
  const seen = hour.seen[viewer].filter((c) => c.about === about);
  const isOldNews = (id: string | null) =>
    state.blocks.some((b) => b.id === id && b.solvedBy === 'help' && b.needs === viewer);
  const differs = seen.some(
    (c) =>
      c.spot !== board.spot &&
      c.blockId !== card.blockId &&
      !isOldNews(c.blockId) &&
      !isOldNews(card.blockId),
  );
  hour.seen[viewer].push({
    spot: board.spot,
    about,
    blockId: card.blockId,
    updatedAt: { ...card.updatedAt },
  });
  const pair = `${viewer}-${about}`;
  if (differs && !hour.puzzled.has(pair)) {
    hour.puzzled.add(pair);
    hour.events.push({ type: 'puzzled', member: viewer, about, spot: board.spot });
    loseTime(hour, 'confusion', BALANCE.confusion.hours, [viewer]);
  }
  return differs;
}

/** この時間に寄るボード。何枚かあれば、どれから寄るかはそのつど変わる */
function boardsOnTheWay(hour: Hour, member: MemberId): Board[] {
  const { state, rng } = hour;
  if (helpOf(state, member)) return [];
  const rest = state.tools.kanban.filter((board) => isAt(hour, member, board.spot));
  const route: Board[] = [];
  while (rest.length > 1) route.push(...rest.splice(Math.floor(rng.next() * rest.length), 1));
  return [...route, ...rest];
}

/** 手順2 */
export function walk(hour: Hour): void {
  const { state, rng } = hour;
  for (const member of MEMBERS) {
    if (helpOf(state, member) || isAway(state, member)) continue;
    hour.passed[member] = ALL_SPOTS.filter(
      (spot) => spot !== OWN_SPOT[member] && chance(rng, passChance(state, member, spot)),
    );
  }

  const visits = MEMBERS.map((member) => ({ member, boards: boardsOnTheWay(hour, member) }));

  for (const { member, boards } of visits)
    for (const board of boards) {
      if (chance(rng, board.freshness)) {
        updateOwnCard(hour, board, member);
      } else {
        const block = noticedBlockOf(state, member);
        if (block) block.notUpdated = true;
      }
    }

  for (const { member, boards } of visits)
    for (const board of boards) {
      const looks = chance(rng, board.freshness);
      const puzzledBy = new Set(
        looks ? MEMBERS.filter((about) => readCard(hour, board, member, about)) : [],
      );
      for (const block of state.blocks) {
        if (block.status !== 'open' || !isOnBoard(state.tools, block)) continue;
        if (!isWrittenOn(board, block)) {
          // 見たボードには載っていない。書いてあるのは、別のボードだけ
          if (looks && block.needs === member) block.overload = 'elsewhere';
          continue;
        }
        if (!looks) {
          if (block.needs === member) block.overlooked = true;
          continue;
        }
        // 食い違う札を見た人は、赤い札を信じきれないことがある
        const believes =
          knows(state, member, block) ||
          !puzzledBy.has(block.owner) ||
          chance(rng, BALANCE.confusion.believeChance);
        if (believes) learn(hour, member, block, { by: 'kanban', spot: board.spot });
        else if (block.needs === member) block.overload = 'confused';
      }
    }
}
