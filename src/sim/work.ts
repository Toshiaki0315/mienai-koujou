// 手順5と7。助けに行く、困りごとを解く、仕事を進める（SPEC.md 4.3）

import { BALANCE, MEMBERS } from './balance';
import { isAway, noticeHoursOf } from './factory';
import { isWrittenOn } from './hidden';
import { helpOf, knows, openBlockOf, realize, writeCard, type Hour } from './hour';
import { addTrust } from './trust';
import type { Block, GameState, Help, MemberId } from './types';

/** 小数の足し算のずれで、終わったはずの作業が残らないようにする */
const EPSILON = 1e-9;

/** どちらかが出張中で、話す手だてがないか。離れている人とは、チャットがあるときだけ一緒に解ける */
const isCutOff = (state: GameState, { owner, helper }: Pick<Help, 'owner' | 'helper'>) =>
  (isAway(state, owner) || isAway(state, helper)) && !state.tools.chat;

/** 1日の始まり。離れて話せなくなった組は、助け合いをやめる。また話せるようになったら、始めから2時間かける */
export function stopCutOffHelps(hour: Hour): void {
  const { state } = hour;
  for (const { blockId, owner, helper } of state.helps.filter((h) => isCutOff(state, h)))
    hour.events.push({ type: 'help_cut_off', blockId, owner, helper });
  state.helps = state.helps.filter((h) => !isCutOff(state, h));
}

/** 手順5。行くかどうかは、解ける人が知っていることだけで決める */
export function goHelp(hour: Hour): void {
  const { state } = hour;
  const known = state.blocks
    .filter((b) => b.status === 'open' && knows(state, b.needs, b))
    .sort((a, b) => b.stuckHours - a.stuckHours);
  for (const { id, owner, needs: helper, noticedAt } of known) {
    if (helpOf(state, owner) || helpOf(state, helper)) continue;
    if (isCutOff(state, { owner, helper })) continue;
    state.helps.push({ blockId: id, owner, helper, hoursLeft: BALANCE.helpHours });
    const troubledSince = { ...(noticedAt ?? hour.now) };
    hour.events.push({ type: 'help_started', blockId: id, owner, helper, troubledSince });
  }
}

function solve(hour: Hour, block: Block, by: 'help' | 'alone'): void {
  // 札を直すのは、1枚目から見て最初に見つけた1枚だけ。ほかのボードには古い札が残る
  const board = hour.state.tools.kanban.find((b) => isWrittenOn(b, block));
  block.status = 'solved';
  block.solvedAt = { ...hour.now };
  block.solvedBy = by;
  hour.events.push({ type: 'solved', blockId: block.id, owner: block.owner, by });
  if (block.lamps.length) {
    block.lamps = [];
    hour.events.push({ type: 'andon_off', blockId: block.id, owner: block.owner });
  }
  if (board) writeCard(hour, board, block.owner, null);
}

function beStuck(hour: Hour, block: Block, hours: number): void {
  block.stuckHours += hours;
  if (block.stuckHours >= noticeHoursOf(hour.state, block.owner)) realize(hour, block);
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
      hour.events.push({ type: 'block_started', blockId: block.id, owner: member });
      if (hour.state.tools.progress) realize(hour, block);
      return;
    }
    me.progress = 0;
    me.cardsDone++;
    hour.events.push({ type: 'card_done', member, card: me.cardsDone });
  }
}

/**
 * 手順7。ふりかえりの1時間は、助け合いも止まる。集まった分の借りをその場で返すので、仕事も進まない。
 * 出張中の人も、自分のカードは出張先でいつもどおり進める。減るのは、困りごとが見える機会だけ（SPEC.md 4.9）
 */
export function spendHour(hour: Hour): void {
  const { state } = hour;
  const helps = hour.isRetro ? [] : state.helps;
  const helping = new Set(helps.flatMap((h) => [h.owner, h.helper]));

  for (const help of helps) {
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
