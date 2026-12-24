// 手順5と7。助けに行く、困りごとを解く、仕事を進める（SPEC.md 4.3）

import { BALANCE, MEMBERS } from './balance';
import { isAway, noticeHoursOf } from './factory';
import { isWrittenOn } from './hidden';
import { helpOf, knows, openBlockOf, writeCard, type Hour } from './hour';
import { addTrust } from './trust';
import type { Block, GameState, MemberId } from './types';

/** 小数の足し算のずれで、終わったはずの作業が残らないようにする */
const EPSILON = 1e-9;

/** 手順5。行くかどうかは、解ける人が知っていることだけで決める */
export function goHelp(hour: Hour): void {
  const { state } = hour;
  const known = state.blocks
    .filter((b) => b.status === 'open' && knows(state, b.needs, b))
    .sort((a, b) => b.stuckHours - a.stuckHours);
  for (const { id, owner, needs: helper } of known) {
    if (helpOf(state, owner) || helpOf(state, helper)) continue;
    // 離れている人とは、チャットがあるときだけ、一緒に解ける
    const isApart = isAway(state, owner) || isAway(state, helper);
    if (isApart && !state.tools.chat) continue;
    state.helps.push({ blockId: id, owner, helper, hoursLeft: BALANCE.helpHours });
    hour.events.push({ type: 'help_started', blockId: id, owner, helper });
  }
}

function solve(hour: Hour, block: Block, by: 'help' | 'alone'): void {
  // 札を直すのは、1枚目から見て最初に見つけた1枚だけ。ほかのボードには古い札が残る
  const board = hour.state.tools.kanban.find((b) => isWrittenOn(b, block));
  block.status = 'solved';
  block.solvedAt = { ...hour.now };
  block.solvedBy = by;
  hour.events.push({ type: 'solved', blockId: block.id, owner: block.owner, by });
  if (board) writeCard(hour, board, block.owner, null);
}

function beStuck(hour: Hour, block: Block, hours: number): void {
  block.stuckHours += hours;
  if (block.stuckHours >= noticeHoursOf(hour.state, block.owner)) block.noticed = true;
  if (block.stuckHours >= BALANCE.selfSolveHours) solve(hour, block, 'alone');
}

function work(hour: Hour, member: MemberId, hours: number): void {
  const me = hour.state.members[member];
  let left = hours;
  while (left > EPSILON && me.cardsDone < BALANCE.cardsPerMember) {
    const block = hour.state.blocks.find(
      (b) => b.owner === member && b.card === me.cardsDone && b.status === 'future',
    );
    const goal = block ? block.at : me.cardHours[me.cardsDone]!;
    const need = goal - me.progress;
    if (need > left + EPSILON) {
      me.progress += left;
      return;
    }
    left -= need;
    if (block) {
      me.progress = goal;
      block.status = 'open';
      block.startedAt = { ...hour.now };
      if (hour.state.tools.progress) block.noticed = true;
      hour.events.push({ type: 'block_started', blockId: block.id, owner: member });
      return;
    }
    me.progress = 0;
    me.cardsDone++;
    hour.events.push({ type: 'card_done', member, card: me.cardsDone });
  }
}

/** 手順7 */
export function spendHour(hour: Hour): void {
  const { state } = hour;
  const helping = new Set(state.helps.flatMap((h) => [h.owner, h.helper]));

  for (const help of state.helps) {
    help.hoursLeft--;
    if (help.hoursLeft > 0) continue;
    solve(hour, state.blocks.find((b) => b.id === help.blockId)!, 'help');
    addTrust(state.members[help.owner], BALANCE.trust.helped);
    addTrust(state.members[help.helper], BALANCE.trust.helper);
  }
  state.helps = state.helps.filter((h) => h.hoursLeft > 0);

  for (const member of MEMBERS) {
    if (helping.has(member)) continue;
    const me = state.members[member];
    const repaid = Math.min(1, me.debt);
    me.debt -= repaid;
    const block = openBlockOf(state, member);
    if (block) beStuck(hour, block, 1 - repaid);
    else work(hour, member, 1 - repaid);
  }
}

/** 全員の、まだ終わっていない仕事の時間 */
export const workLeft = ({ members }: GameState): number =>
  MEMBERS.reduce((sum, member) => {
    const { cardHours, cardsDone, progress } = members[member];
    return sum + cardHours.slice(cardsDone).reduce((a, b) => a + b, 0) - progress;
  }, 0);
