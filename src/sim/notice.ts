// 手順3と4。あんどんを鳴らす、チャットに書く（SPEC.md 4.3、4.5）

import { BALANCE, MEMBERS } from './balance';
import { isAway } from './factory';
import { chance, helpOf, isAt, learn, noticedBlockOf, speakUp, type Hour } from './hour';
import { loseTime } from './overhead';
import { addTrust, honestyOf } from './trust';
import type { Block } from './types';

/**
 * あんどんやチャットで知らせる。知らせの場が1つだけなら、全員が気づく。
 * 増えるほど慣れてしまい、気に留めない人が出る。気づいた人は、手が止まる
 */
function notify(
  hour: Hour,
  block: Block,
  kind: 'andon' | 'chat',
  attention: number,
  interruptHours: number,
): void {
  const { state, rng } = hour;
  const { andon, chat } = state.tools;
  const sources = andon.length + (chat ? 1 : 0);
  const { noticeChance } = BALANCE;
  const probability = attention * noticeChance[Math.min(sources, noticeChance.length) - 1]!;
  const listeners = MEMBERS.filter(
    (m) =>
      m !== block.owner &&
      // あんどんの音は、出張先までは届かない。チャットなら、どこでも読める
      (kind === 'chat' || !isAway(state, m)) &&
      (probability >= 1 || chance(rng, probability)),
  );
  for (const m of [block.owner, ...listeners]) learn(hour, m, block, { by: kind });
  block.overload = listeners.includes(block.needs) ? null : 'ignored';
  hour.toldToday.add(block.id);
  loseTime(hour, kind, interruptHours, listeners);
}

/** 手順3 */
export function ringAndon(hour: Hour): void {
  const { state, rng } = hour;
  const { andon } = state.tools;

  for (const member of MEMBERS) {
    const block = noticedBlockOf(state, member);
    if (!block || block.rung || hour.consideredRinging.has(block.id)) continue;
    const near = andon.find(({ spot }) => isAt(hour, member, spot));
    if (helpOf(state, member) || !near) continue;

    hour.consideredRinging.add(block.id);
    if (!chance(rng, honestyOf(state.members[member].trust) * BALANCE.openness[member])) {
      block.unsaid = true;
      continue;
    }

    hour.ringers.push(member);
    speakUp(block);
    hour.events.push({ type: 'andon_rung', blockId: block.id, owner: member, spot: near.spot });
    const { interruptHours, annoyedFromNthRing, annoyedTrust } = BALANCE.andon;
    notify(hour, block, 'andon', 1, interruptHours);
    // 鳴らすのは1件につき1回。解ける人が顔を上げなかったときだけ、次の日にもう一度鳴らせる
    block.rung = block.overload !== 'ignored';
    if (hour.ringers.length >= annoyedFromNthRing) addTrust(state.members[member], annoyedTrust);
  }
}

/** 手順4。どこにいても書ける。声に出さなくてよいので、口に出しやすさは掛けない */
export function postToChat(hour: Hour): void {
  const { state, rng } = hour;
  const { chat } = state.tools;
  if (!chat) return;

  for (const member of MEMBERS) {
    const block = noticedBlockOf(state, member);
    if (!block || helpOf(state, member) || hour.keptQuiet.has(member)) continue;
    if (hour.toldToday.has(block.id) || hour.consideredPosting.has(block.id)) continue;

    hour.consideredPosting.add(block.id);
    if (!chance(rng, honestyOf(state.members[member].trust))) {
      block.unsaid = true;
      continue;
    }
    speakUp(block);
    hour.events.push({ type: 'chat_posted', blockId: block.id, owner: member });
    notify(hour, block, 'chat', chat.attention, BALANCE.chat.interruptHours);
  }
}
