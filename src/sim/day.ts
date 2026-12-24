// 1日の進み方。SPEC.md 4.3。手順の番号は仕様と同じ。

import { BALANCE, MEMBERS, OWN_SPOT, SHARED_SPOTS } from './balance';
import { forEachMember } from './create';
import { hiddenCause, isOnBoard } from './hidden';
import { applyAction, loseTime } from './morning';
import { createRng, type Rng } from './rng';
import { addTrust, clamp, honestyOf, trustLevelOf } from './trust';
import type {
  Activity,
  Block,
  DayLog,
  GameState,
  MemberId,
  Moment,
  MorningAction,
  SpotId,
  TickLog,
} from './types';

/** 小数の足し算のずれで、終わったはずの作業が残らないようにする */
const EPSILON = 1e-9;

const ALL_SPOTS: readonly SpotId[] = [...SHARED_SPOTS, ...Object.values(OWN_SPOT), 'meeting'];

/** 1日を進めるあいだだけ使うもの。Hour と中身を共有するので、項目を代入し直さない */
interface Today {
  /** 書き換えてよい、その日の state */
  readonly state: GameState;
  readonly rng: Rng;
  readonly overhead: DayLog['overhead'];
  /** 今日、気づいている詰まりを出さずに「順調」とした人。今日はもう「止まり」と書かない */
  readonly keptQuiet: Set<MemberId>;
  /** 今日、あんどんを鳴らすか迷い終えた詰まり */
  readonly consideredRinging: Set<string>;
  /** 今日あんどんを鳴らした人。鳴った順 */
  readonly ringers: MemberId[];
}

/** 1時間ぶん */
interface Hour extends Today {
  now: Moment;
  passed: Record<MemberId, SpotId[]>;
  events: TickLog['events'];
}

const chance = (rng: Rng, probability: number) => rng.next() < probability;

const openBlockOf = (state: GameState, member: MemberId) =>
  state.blocks.find((b) => b.owner === member && b.status === 'open');

/** 本人が気づいている、まだ解けていない詰まり */
function noticedBlockOf(state: GameState, member: MemberId): Block | undefined {
  const block = openBlockOf(state, member);
  return block?.noticed ? block : undefined;
}

const helpOf = (state: GameState, member: MemberId) =>
  state.helps.find((h) => h.owner === member || h.helper === member);

const knows = (state: GameState, member: MemberId, block: Block) =>
  state.members[member].knows.includes(block.id);

function learn(state: GameState, member: MemberId, block: Block): void {
  if (!knows(state, member, block)) state.members[member].knows.push(block.id);
}

function everyoneLearns(state: GameState, block: Block): void {
  for (const m of MEMBERS) learn(state, m, block);
}

const isAt = (hour: Hour, member: MemberId, spot: SpotId) =>
  OWN_SPOT[member] === spot || hour.passed[member].includes(spot);

/** 自分の札を書く。block を渡せば「止まり」、null なら「順調」 */
function writeCard(hour: Hour, member: MemberId, block: Block | null): void {
  const { kanban } = hour.state.tools;
  if (!kanban) return;
  const card = {
    status: block ? ('stuck' as const) : ('ok' as const),
    cardsDone: hour.state.members[member].cardsDone,
    blockId: block?.id ?? null,
  };
  kanban.cards[member] = { ...card, updatedAt: { ...hour.now } };
  hour.events.push({ type: 'card_updated', member, ...card });
}

/** 詰まりを出した。前に「順調」としたことは打ち消す */
function speakUp(block: Block): void {
  block.unsaid = false;
}

/**
 * 「順調」とした。気づいている詰まりがあれば、言い出せなかったことになる。
 * 詰まりがないときの正直な「順調」は、同じ日にあとから起きた詰まりを書く妨げにならない
 */
function sayOk(hour: Hour, member: MemberId): void {
  const block = noticedBlockOf(hour.state, member);
  if (!block) return;
  block.unsaid = true;
  hour.keptQuiet.add(member);
}

/** 手順1 */
function holdStandup(hour: Hour): void {
  const { state, rng, overhead } = hour;
  const { kanban } = state.tools;
  let issues = 0;

  for (const member of MEMBERS) {
    const block = openBlockOf(state, member);
    if (block) block.noticed = true;

    const willTell = () =>
      chance(
        rng,
        honestyOf(state.members[member].trust) * (kanban ? 1 : BALANCE.openness[member]),
      );
    if (block && (isOnBoard(state.tools, block) || willTell())) {
      issues++;
      speakUp(block);
      everyoneLearns(state, block);
      hour.events.push({ type: 'said_at_standup', blockId: block.id, owner: member });
      writeCard(hour, member, block);
    } else {
      sayOk(hour, member);
      writeCard(hour, member, null);
    }
  }

  const { baseHours, hoursPerIssue, maxHours, gatherHours } = BALANCE.standup;
  loseTime(state, overhead, 'standup', Math.min(maxHours, baseHours + issues * hoursPerIssue));
  if (kanban) {
    const fromAfar = MEMBERS.filter(
      (m) => OWN_SPOT[m] !== kanban.spot && !state.members[m].habits.includes(kanban.spot),
    );
    loseTime(state, overhead, 'gather', gatherHours, fromAfar);
  }
}

function passChance(state: GameState, member: MemberId, spot: SpotId): number {
  const { habit, notHabit, meeting, othersDesk } = BALANCE.passChance;
  if (spot === 'meeting') return meeting;
  if (!SHARED_SPOTS.includes(spot)) return othersDesk;
  return state.members[member].habits.includes(spot) ? habit : notHabit;
}

/** ボードの前で自分の札を更新する */
function updateOwnCard(hour: Hour, member: MemberId): void {
  const { state, rng } = hour;
  const block = noticedBlockOf(state, member);
  if (block && isOnBoard(state.tools, block)) {
    writeCard(hour, member, block);
    return;
  }
  const tells =
    block && !hour.keptQuiet.has(member) && chance(rng, honestyOf(state.members[member].trust));
  if (tells) {
    speakUp(block);
    writeCard(hour, member, block);
  } else {
    sayOk(hour, member);
    writeCard(hour, member, null);
  }
}

/** 手順2 */
function walk(hour: Hour): void {
  const { state, rng } = hour;
  for (const member of MEMBERS) {
    if (helpOf(state, member)) continue;
    hour.passed[member] = ALL_SPOTS.filter(
      (spot) => spot !== OWN_SPOT[member] && chance(rng, passChance(state, member, spot)),
    );
  }

  const { kanban } = state.tools;
  if (!kanban) return;
  const atBoard = MEMBERS.filter((m) => !helpOf(state, m) && isAt(hour, m, kanban.spot));

  for (const member of atBoard) {
    if (chance(rng, kanban.freshness)) {
      updateOwnCard(hour, member);
    } else {
      const block = noticedBlockOf(state, member);
      if (block) block.notUpdated = true;
    }
  }

  for (const member of atBoard) {
    const looks = chance(rng, kanban.freshness);
    for (const block of state.blocks) {
      if (block.status !== 'open' || !isOnBoard(state.tools, block)) continue;
      if (looks) learn(state, member, block);
      else if (block.needs === member) block.overlooked = true;
    }
  }
}

/** 手順3 */
function ringAndon(hour: Hour): void {
  const { state, rng, overhead } = hour;
  const { andon } = state.tools;
  if (!andon) return;

  for (const member of MEMBERS) {
    const block = noticedBlockOf(state, member);
    if (!block || block.rung || hour.consideredRinging.has(block.id)) continue;
    if (helpOf(state, member) || !isAt(hour, member, andon.spot)) continue;

    hour.consideredRinging.add(block.id);
    if (!chance(rng, honestyOf(state.members[member].trust) * BALANCE.openness[member])) {
      block.unsaid = true;
      continue;
    }

    hour.ringers.push(member);
    block.rung = true;
    speakUp(block);
    everyoneLearns(state, block);
    hour.events.push({ type: 'andon_rung', blockId: block.id, owner: member });
    const { interruptHours, annoyedFromNthRing, annoyedTrust } = BALANCE.andon;
    const others = MEMBERS.filter((m) => m !== member);
    loseTime(state, overhead, 'andon', interruptHours, others);
    if (hour.ringers.length >= annoyedFromNthRing) addTrust(state.members[member], annoyedTrust);
  }
}

/** 手順4。行くかどうかは、解ける人が知っていることだけで決める */
function goHelp(hour: Hour): void {
  const { state } = hour;
  const known = state.blocks
    .filter((b) => b.status === 'open' && knows(state, b.needs, b))
    .sort((a, b) => b.stuckHours - a.stuckHours);
  for (const { id, owner, needs: helper } of known) {
    if (helpOf(state, owner) || helpOf(state, helper)) continue;
    state.helps.push({ blockId: id, owner, helper, hoursLeft: BALANCE.helpHours });
    hour.events.push({ type: 'help_started', blockId: id, owner, helper });
  }
}

function activityOf(state: GameState, member: MemberId): Activity {
  if (helpOf(state, member)) return 'help';
  if (openBlockOf(state, member)) return 'stuck';
  return state.members[member].cardsDone >= BALANCE.cardsPerMember ? 'done' : 'work';
}

/** 手順5 */
function record({ state, rng, passed, events }: Hour): TickLog {
  return {
    members: forEachMember((member) => {
      const activity = activityOf(state, member);
      const { stuck, other } = BALANCE.standUpChance;
      return {
        activity,
        stoodUp: chance(rng, activity === 'stuck' ? stuck : other),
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
        onBoard: isOnBoard(state.tools, b),
      })),
    events,
  };
}

function solve(hour: Hour, block: Block, by: 'help' | 'alone'): void {
  const wasOnBoard = isOnBoard(hour.state.tools, block);
  block.status = 'solved';
  block.solvedAt = { ...hour.now };
  block.solvedBy = by;
  hour.events.push({ type: 'solved', blockId: block.id, owner: block.owner, by });
  if (wasOnBoard) writeCard(hour, block.owner, null);
}

function beStuck(hour: Hour, block: Block, hours: number): void {
  block.stuckHours += hours;
  if (block.stuckHours >= BALANCE.noticeHours[block.owner]) block.noticed = true;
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
      return;
    }
    me.progress = 0;
    me.cardsDone++;
    hour.events.push({ type: 'card_done', member, card: me.cardsDone });
  }
}

/** 手順6 */
function spendHour(hour: Hour): void {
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

/** 夕方 */
function closeDay({ state, overhead }: Today): void {
  for (const member of MEMBERS) {
    const block = openBlockOf(state, member);
    if (block && block.stuckHours >= BALANCE.trust.longStuckHours)
      addTrust(state.members[member], BALANCE.trust.longStuck);
  }

  const { kanban, standup, andon } = state.tools;
  if (!kanban) return;
  const { updateHours, freshUp, freshDown, freshMin, freshMax } = BALANCE.kanban;
  loseTime(state, overhead, 'kanban', updateHours);
  if (standup && andon) loseTime(state, overhead, 'duplicate', BALANCE.duplicateHours);
  kanban.freshness = clamp(
    kanban.freshness + (standup ? freshUp : freshDown),
    freshMin,
    freshMax,
  );
}

/** 朝の操作を受けて 1 日ぶん進め、history に DayLog を足す。できない操作なら例外 */
export function playDay(before: GameState, action: MorningAction): GameState {
  if (before.day > BALANCE.days) throw new Error('10日間は終わりました');

  // 過去の記録は書き換えないので、そのまま引き継ぐ
  const state: GameState = { ...structuredClone({ ...before, history: [] }), history: [] };
  const today: Today = {
    state,
    rng: createRng(before.rng),
    overhead: { standup: 0, gather: 0, kanban: 0, duplicate: 0, andon: 0, move: 0, check: 0 },
    keptQuiet: new Set(),
    consideredRinging: new Set(),
    ringers: [],
  };
  const { day } = before;
  applyAction(state, today.overhead, action);

  const ticks = Array.from({ length: BALANCE.ticksPerDay }, (_, tick) => {
    const hour: Hour = {
      ...today,
      now: { day, tick },
      passed: forEachMember(() => []),
      events: [],
    };
    if (tick === 0 && state.tools.standup) holdStandup(hour);
    if (BALANCE.walkTicks.some((t) => t === tick)) walk(hour);
    ringAndon(hour);
    goHelp(hour);
    const log = record(hour);
    spendHour(hour);
    return log;
  });
  closeDay(today);

  return {
    ...state,
    day: day + 1,
    history: [
      ...before.history,
      { day, action: { ...action }, check: null, ticks, overhead: today.overhead },
    ],
    rng: today.rng.state(),
  };
}
