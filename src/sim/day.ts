// 1日の進み方。SPEC.md 4.3。手順の番号は仕様と同じ。

import { BALANCE, forEachMember, MEMBERS } from './balance';
import { isAway, presentMembers, startIncident } from './factory';
import { hiddenCause, isOnBoard, overloadOf } from './hidden';
import { chance, helpOf, knows, openBlockOf, type Hour, type Today } from './hour';
import { holdMeeting, holdRetro } from './meeting';
import { countTroubledHour, postMoods } from './mood';
import { applyActions } from './morning';
import { postToChat, ringAndon } from './notice';
import { loseTime, noOverhead } from './overhead';
import { createRng } from './rng';
import { addTrust, clamp, trustLevelOf } from './trust';
import type { Activity, GameState, MemberId, MorningAction, TickLog } from './types';
import { walk } from './walk';
import { goHelp, spendHour, stopCutOffHelps, workLeft } from './work';

function activityOf(state: GameState, member: MemberId): Activity {
  if (helpOf(state, member)) return 'help';
  if (openBlockOf(state, member)) return 'stuck';
  return state.members[member].cardsDone >= BALANCE.cardsPerMember ? 'done' : 'work';
}

/** 手順6 */
function record({ state, rng, passed, events, isRetro }: Hour): Omit<TickLog, 'workLeft'> {
  return {
    members: forEachMember((member) => {
      const activity = activityOf(state, member);
      const { stuck, other } = BALANCE.standUpChance;
      const standsUp = chance(rng, activity === 'stuck' ? stuck : other);
      return {
        activity,
        stoodUp: standsUp && !isRetro && !isAway(state, member),
        passed: passed[member],
        trustLevel: trustLevelOf(state.members[member].trust),
      };
    }),
    hidden: state.blocks
      .filter((b) => b.status === 'open' && !knows(state, b.needs, b))
      .map((b) => ({
        blockId: b.id,
        owner: b.owner,
        needs: b.needs,
        cause: hiddenCause(state.tools, b),
        overload: overloadOf(state.tools, b),
        onBoard: isOnBoard(state.tools, b),
      })),
    events,
  };
}

/** 夕方。失った時間は次の日の作業から引くので、10日目の分は、間に合うかどうかに響かない（SPEC.md 4.3） */
function closeDay(today: Today): void {
  const { state } = today;
  for (const member of MEMBERS) {
    const block = openBlockOf(state, member);
    if (block && block.stuckHours >= BALANCE.trust.longStuckHours)
      addTrust(state.members[member], BALANCE.trust.longStuck);
  }

  const { kanban, andon, standup, evening, chat, progress } = state.tools;
  const { updateHours, freshUp, freshDown, freshMin, freshMax } = BALANCE.kanban;
  const present = presentMembers(state);
  loseTime(today, 'kanban', updateHours * kanban.length, present);
  // 会を開くのは1枚目の前だけ。2枚目からは、会があっても見る習慣がつかない
  kanban.forEach((board, i) => {
    const change = i === 0 && (standup || evening) ? freshUp : freshDown;
    board.freshness = clamp(board.freshness + change, freshMin, freshMax);
  });

  if (chat) {
    const { readHours, attentionDown, attentionMin } = BALANCE.chat;
    loseTime(today, 'chat', readHours);
    chat.attention = Math.max(attentionMin, chat.attention + attentionDown);
  }
  if (progress) {
    loseTime(today, 'progress', BALANCE.progress.writeHours);
    for (const member of MEMBERS)
      if (openBlockOf(state, member))
        addTrust(state.members[member], BALANCE.progress.behindTrust);
  }

  const kinds = [standup || evening, kanban.length, andon.length, chat].filter(Boolean).length;
  const { from, hours, moreHours } = BALANCE.duplicate;
  if (kinds >= from)
    loseTime(today, 'duplicate', hours + (kinds - from) * moreHours, present);
}

/** 朝の操作を受けて 1 日ぶん進め、history に DayLog を足す。できない操作なら例外 */
export function playDay(
  before: GameState,
  morning: MorningAction | readonly MorningAction[],
): GameState {
  if (before.day > BALANCE.days) throw new Error('10日間は終わりました');

  // 過去の記録は書き換えないので、そのまま引き継ぐ
  const state: GameState = { ...structuredClone({ ...before, history: [] }), history: [] };
  const today: Today = {
    state,
    rng: createRng(before.rng),
    history: before.history,
    ticks: [],
    overhead: noOverhead(),
    keptQuiet: new Set(),
    consideredRinging: new Set(),
    ringers: [],
    toldToday: new Set(),
    consideredPosting: new Set(),
    troubledHours: forEachMember(() => 0),
    seen: forEachMember(() => []),
    puzzled: new Set(),
  };
  const { day } = before;
  const actions = [morning].flat().filter((a) => a.type !== 'none');
  startIncident(state);
  applyActions(today, actions);

  const { ticks } = today;
  for (let tick = 0; tick < BALANCE.ticksPerDay; tick++) {
    const hour: Hour = {
      ...today,
      now: { day, tick },
      passed: forEachMember(() => []),
      events: [],
      gathered: null,
      isRetro: tick === BALANCE.retro.tick && state.tools.retro,
    };
    if (tick === 0) stopCutOffHelps(hour);
    if (tick === 0 && state.tools.standup) holdMeeting(hour, 'standup');
    if (tick === BALANCE.evening.tick && state.tools.evening) holdMeeting(hour, 'evening');
    if (hour.isRetro) holdRetro(hour);
    else {
      if (BALANCE.walkTicks.some((t) => t === tick)) walk(hour);
      ringAndon(hour);
      postToChat(hour);
      goHelp(hour);
    }
    const log = record(hour);
    countTroubledHour(hour);
    spendHour(hour);
    ticks.push({ ...log, workLeft: workLeft(state) });
  }
  closeDay(today);
  state.tools.retro = false;
  const moods = postMoods(
    today,
    ticks.flatMap((t) => t.events),
  );

  return {
    ...state,
    day: day + 1,
    history: [
      ...before.history,
      { day, actions: structuredClone(actions), check: null, ticks, overhead: today.overhead, moods },
    ],
    rng: today.rng.state(),
  };
}
