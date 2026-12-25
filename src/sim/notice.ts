// 手順3と4。あんどんを鳴らす、チャットに書く（SPEC.md 4.3、4.5）

import { BALANCE, isHeardByAll, MEMBERS, OWN_SPOT } from './balance';
import { isAway } from './factory';
import {
  chance,
  helpOf,
  isAt,
  keepIn,
  knows,
  learn,
  noticedBlockOf,
  speakUp,
  type Hour,
} from './hour';
import { loseTime } from './overhead';
import { addTrust, honestyOf } from './trust';
import type { Block, GameState, MemberId, SpotId } from './types';

/**
 * 知らせに気づく確率。知らせの場が1つだけなら、届いた人は必ず気づく。
 * 増えるほど慣れてしまい、気に留めない人が出る
 */
function noticeChanceOf({ andon, chat }: GameState['tools']): number {
  const { noticeChance } = BALANCE;
  return noticeChance[Math.min(andon.length + (chat ? 1 : 0), noticeChance.length) - 1]!;
}

const notices = ({ rng }: Hour, probability: number) => probability >= 1 || chance(rng, probability);

/**
 * member が、この時間に spot のそばにいるか。助け合いの最中に手伝う人は、相手の席にいる。
 * 会のある時間は、全員が一度そこに集まる
 */
function isNear(hour: Hour, member: MemberId, spot: SpotId): boolean {
  const { state } = hour;
  if (isAway(state, member)) return false;
  if (hour.gathered === spot) return true;
  const help = helpOf(state, member);
  const visits = help?.helper === member && !isAway(state, help.owner);
  return visits ? OWN_SPOT[help.owner] === spot : isAt(hour, member, spot);
}

/** あんどんの音が届くか。出張先までは届かない */
const canHear = (hour: Hour, member: MemberId, spot: SpotId) =>
  isHeardByAll(spot) ? !isAway(hour.state, member) : isNear(hour, member, spot);

/** 気づいた人に伝わる。もう知っている困りごとでも、顔を上げるので手が止まる */
function reach(
  hour: Hour,
  block: Block,
  from: { by: 'andon'; spot: SpotId } | { by: 'chat' },
  listeners: readonly MemberId[],
): void {
  for (const m of [block.owner, ...listeners]) learn(hour, m, block, from);
  hour.toldToday.add(block.id);
  loseTime(hour, from.by, BALANCE[from.by].interruptHours, listeners);
}

/**
 * 部署の中や会議室で鳴ったあんどんは、灯りがついているあいだ、そばに来た人も気づく。
 * 気に留めるかどうかは、そばにいる1時間ごとに決まる。長くそばにいる人ほど、気づきやすい。
 * 通りがかりに見るだけなので、手は止まらない。
 * 共用の場所のものは、音がもう全員に届いている。気に留めなかった人は、灯りも気に留めない
 */
function seeLamps(hour: Hour): void {
  const { state } = hour;
  const probability = noticeChanceOf(state.tools);
  for (const block of state.blocks)
    for (const spot of block.lamps.filter((s) => !isHeardByAll(s)))
      for (const member of MEMBERS) {
        if (state.members[member].knows.includes(block.id) || !isNear(hour, member, spot)) continue;
        const noticed = notices(hour, probability);
        if (noticed) learn(hour, member, block, { by: 'andon', spot });
        if (member !== block.needs) continue;
        block.overload = noticed ? null : 'ignored';
        block.rung ||= noticed;
      }
}

/** その詰まりで、いま鳴らせるあんどん。何か所かのそばにいれば、全員に聞こえるほうにする */
function andonFor(hour: Hour, member: MemberId, block: Block): SpotId | undefined {
  const spots = hour.state.tools.andon
    .map(({ spot }) => spot)
    // 部署の中の灯りがついたままなら、鳴らし直しても、聞こえる人は同じ
    .filter((s) => isAt(hour, member, s) && (isHeardByAll(s) || !block.lamps.includes(s)));
  return spots.find(isHeardByAll) ?? spots[0];
}

/**
 * 手順3。解ける人がもう知っていても鳴らす。知っているかどうかは、鳴らす人にはわからない。
 * 会やボードで「順調」とした人（keptQuiet）も鳴らせる。みんなの前で話せなかったことを、もう一度出せる機会にするため
 */
export function ringAndon(hour: Hour): void {
  const { state, rng } = hour;
  if (!state.tools.andon.length) return;
  seeLamps(hour);

  for (const member of MEMBERS) {
    const block = noticedBlockOf(state, member);
    if (!block || block.rung || hour.consideredRinging.has(block.id)) continue;
    const spot = andonFor(hour, member, block);
    if (helpOf(state, member) || !spot) continue;

    hour.consideredRinging.add(block.id);
    if (!chance(rng, honestyOf(state.members[member].trust) * BALANCE.openness[member])) {
      keepIn(block);
      continue;
    }

    hour.ringers.push(member);
    speakUp(block);
    const probability = noticeChanceOf(state.tools);
    const interrupted = MEMBERS.filter(
      (m) => m !== member && canHear(hour, m, spot) && notices(hour, probability),
    );
    hour.events.push({ type: 'andon_rung', blockId: block.id, owner: member, spot, interrupted });
    reach(hour, block, { by: 'andon', spot }, interrupted);
    if (!block.lamps.includes(spot)) block.lamps.push(spot);
    // 鳴らすのは1件につき1回。解ける人が顔を上げなかったときだけ、次の日にもう一度鳴らせる。
    // 別の場でもう知っていて顔を上げなかったのかどうかは、鳴らした人にはわからない
    block.rung = interrupted.includes(block.needs);
    if (knows(state, block.needs, block)) block.overload = null;
    else block.overload = canHear(hour, block.needs, spot) ? 'ignored' : 'unheard';
    const { annoyedFromNthRing, annoyedTrust } = BALANCE.andon;
    if (hour.ringers.length >= annoyedFromNthRing) addTrust(state.members[member], annoyedTrust);
  }
}

/**
 * 手順4。どこにいても書ける。声に出さなくてよいので、口に出しやすさは掛けない。
 * 助けが来るまで、次の日も書く。解ける人が知っているかは書く人にはわからないので、催促になる。
 * あんどんを鳴らせなかった人（consideredRinging）も書ける。みんなの手を止めずに出せる、別の機会になる
 */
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
      keepIn(block);
      continue;
    }
    speakUp(block);
    // チャットなら、出張先でも読める
    const probability = chat.attention * noticeChanceOf(state.tools);
    const interrupted = MEMBERS.filter((m) => m !== member && notices(hour, probability));
    hour.events.push({ type: 'chat_posted', blockId: block.id, owner: member, interrupted });
    reach(hour, block, { by: 'chat' }, interrupted);
    block.overload = knows(state, block.needs, block) ? null : 'ignored';
  }
}
