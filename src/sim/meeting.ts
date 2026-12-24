// 手順1。全員で集まる場。朝会、夕会、ふりかえり（SPEC.md 4.3、4.6）

import { BALANCE, MEMBERS, OWN_SPOT } from './balance';
import { isOnBoard } from './hidden';
import { chance, learn, leavesToOther, openBlockOf, sayOk, speakUp, writeCard, type Hour } from './hour';
import { loseTime } from './overhead';
import { addTrust, honestyOf } from './trust';
import type { Block, GameState, MemberId, SpotId } from './types';

/** 全員がその場で知る */
function everyoneLearns(hour: Hour, block: Block): void {
  for (const m of MEMBERS) learn(hour.state, m, block);
  hour.toldToday.add(block.id);
}

/** 会で、詰まりを隠さず出す確率。会議室ならまわりを気にせず話せるので、言い出せないことが減る */
function honestyAt(spot: SpotId, state: GameState, member: MemberId): number {
  const honesty = honestyOf(state.members[member].trust);
  return spot === 'meeting' ? 1 - (1 - honesty) * BALANCE.meetingRoom.quietRate : honesty;
}

/** 手順1。朝会と夕会。1枚目のボードの前で開く。ボードがなければ会議室 */
export function holdMeeting(hour: Hour, kind: 'standup' | 'evening'): void {
  const { state, rng } = hour;
  const [board] = state.tools.kanban;
  const spot = board?.spot ?? 'meeting';
  let issues = 0;

  for (const member of MEMBERS) {
    const block = openBlockOf(state, member);
    if (block) block.noticed = true;
    // このボードには載っていないので、集まった人には中身が伝わらない
    if (block && board && leavesToOther(hour, board, block)) {
      block.overload = 'elsewhere';
      hour.events.push({ type: 'said_elsewhere', blockId: block.id, owner: member });
      continue;
    }

    // 朝会で「順調です」と言った人は、その日の夕会でも言い出せない
    const ease = kind === 'evening' ? BALANCE.evening.tellChance : 1;
    const willTell = () =>
      !hour.keptQuiet.has(member) &&
      chance(
        rng,
        honestyAt(spot, state, member) * (board ? 1 : BALANCE.openness[member]) * ease,
      );
    if (block && (isOnBoard(state.tools, block) || willTell())) {
      issues++;
      speakUp(block);
      everyoneLearns(hour, block);
      const type = kind === 'standup' ? 'said_at_standup' : 'said_at_evening';
      hour.events.push({ type, blockId: block.id, owner: member });
      if (board) writeCard(hour, board, member, block);
    } else {
      sayOk(hour, member);
      if (board) writeCard(hour, board, member, null);
    }
  }

  const { baseHours, hoursPerIssue, maxHours, gatherHours } = BALANCE.standup;
  loseTime(hour, kind, Math.min(maxHours, baseHours + issues * hoursPerIssue));
  const fromAfar = MEMBERS.filter(
    (m) => OWN_SPOT[m] !== spot && !state.members[m].habits.includes(spot),
  );
  loseTime(hour, 'gather', gatherHours, fromAfar);
}

/** 手順1。ふりかえり。進め方を話し合う場なので、個々の詰まりは話に出ない */
export function holdRetro(hour: Hour): void {
  const { state } = hour;
  const { hours, trust, moreActions } = BALANCE.retro;
  loseTime(hour, 'retro', hours);
  for (const m of MEMBERS) addTrust(state.members[m], trust);
  state.morningLimit += moreActions;
  hour.events.push({ type: 'retro_held' });
}
