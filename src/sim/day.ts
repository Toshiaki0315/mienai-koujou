// 1日の進み方。SPEC.md 4.3。手順の番号は仕様と同じ。

import { BALANCE, forEachMember, MEMBERS, OWN_SPOT, SHARED_SPOTS } from './balance';
import { hiddenCause, isOnBoard, isWrittenOn, overloadOf } from './hidden';
import { applyActions, loseTime } from './morning';
import { createRng, type Rng } from './rng';
import { addTrust, clamp, honestyOf, trustLevelOf } from './trust';
import type {
  Activity,
  Block,
  Board,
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

const ALL_SPOTS: readonly SpotId[] = [
  ...SHARED_SPOTS,
  ...new Set(Object.values(OWN_SPOT)),
  'meeting',
];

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
  /** 今日、話すか、鳴らすか、書き込むかした詰まり。同じ日に重ねてチャットには書かない */
  readonly toldToday: Set<string>;
  /** 今日、チャットに書くか迷い終えた詰まり */
  readonly consideredPosting: Set<string>;
  /** 今日、ボードで見た札。見た人ごとに残す */
  readonly seen: Record<MemberId, SeenCard[]>;
  /** 今日、食い違いに迷った組。同じ人が同じ人の札に迷うのは、1日1回まで */
  readonly puzzled: Set<string>;
}

interface SeenCard {
  spot: SpotId;
  about: MemberId;
  /** 札に書いてあった詰まり。「順調」なら null */
  blockId: string | null;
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

/** 全員がその場で知る */
function everyoneLearns(hour: Hour, block: Block): void {
  for (const m of MEMBERS) learn(hour.state, m, block);
  hour.toldToday.add(block.id);
}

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
  const { state, rng, overhead } = hour;
  const { andon, chat } = state.tools;
  const sources = andon.length + (chat ? 1 : 0);
  const { noticeChance } = BALANCE;
  const probability = attention * noticeChance[Math.min(sources, noticeChance.length) - 1]!;
  const listeners = MEMBERS.filter(
    (m) => m !== block.owner && (probability >= 1 || chance(rng, probability)),
  );
  for (const m of [block.owner, ...listeners]) learn(state, m, block);
  block.overload = listeners.includes(block.needs) ? null : 'ignored';
  hour.toldToday.add(block.id);
  loseTime(state, overhead, kind, interruptHours, listeners);
}

const isAt = (hour: Hour, member: MemberId, spot: SpotId) =>
  OWN_SPOT[member] === spot || hour.passed[member].includes(spot);

/** 自分の札を書く。block を渡せば「止まり」、null なら「順調」 */
function writeCard(hour: Hour, board: Board, member: MemberId, block: Block | null): void {
  const card = {
    status: block ? ('stuck' as const) : ('ok' as const),
    cardsDone: hour.state.members[member].cardsDone,
    blockId: block?.id ?? null,
  };
  board.cards[member] = { ...card, updatedAt: { ...hour.now } };
  hour.events.push({ type: 'card_updated', member, spot: board.spot, ...card });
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

/** 手順1。朝会と夕会。1枚目のボードの前で開く。ボードがなければ会議室 */
function holdMeeting(hour: Hour, kind: 'standup' | 'evening'): void {
  const { state, rng, overhead } = hour;
  const [board] = state.tools.kanban;
  let issues = 0;

  for (const member of MEMBERS) {
    const block = openBlockOf(state, member);
    if (block) block.noticed = true;

    // 朝会で「順調です」と言った人は、その日の夕会でも言い出せない
    const ease = kind === 'evening' ? BALANCE.evening.tellChance : 1;
    const willTell = () =>
      !hour.keptQuiet.has(member) &&
      chance(
        rng,
        honestyOf(state.members[member].trust) * (board ? 1 : BALANCE.openness[member]) * ease,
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
  loseTime(state, overhead, kind, Math.min(maxHours, baseHours + issues * hoursPerIssue));
  const spot = board?.spot ?? 'meeting';
  const fromAfar = MEMBERS.filter(
    (m) => OWN_SPOT[m] !== spot && !state.members[m].habits.includes(spot),
  );
  loseTime(state, overhead, 'gather', gatherHours, fromAfar);
}

/** 手順1。ふりかえり。進め方を話し合う場なので、個々の詰まりは話に出ない */
function holdRetro({ state, overhead, events }: Hour): void {
  const { hours, trust, moreActions } = BALANCE.retro;
  loseTime(state, overhead, 'retro', hours);
  for (const m of MEMBERS) addTrust(state.members[m], trust);
  state.morningLimit += moreActions;
  events.push({ type: 'retro_held' });
}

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
  // ほかのボードにもう書いてあるなら、ここにも迷わず書く
  if (block && isOnBoard(state.tools, block)) {
    writeCard(hour, board, member, block);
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
  const { state, overhead } = hour;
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
  hour.seen[viewer].push({ spot: board.spot, about, blockId: card.blockId });
  const pair = `${viewer}-${about}`;
  if (differs && !hour.puzzled.has(pair)) {
    hour.puzzled.add(pair);
    hour.events.push({ type: 'puzzled', member: viewer, about, spot: board.spot });
    loseTime(state, overhead, 'confusion', BALANCE.confusion.hours, [viewer]);
  }
  return differs;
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
  const visits = kanban.map((board) => ({
    board,
    people: MEMBERS.filter((m) => !helpOf(state, m) && isAt(hour, m, board.spot)),
  }));

  for (const { board, people } of visits)
    for (const member of people) {
      if (chance(rng, board.freshness)) {
        updateOwnCard(hour, board, member);
      } else {
        const block = noticedBlockOf(state, member);
        if (block) block.notUpdated = true;
      }
    }

  for (const { board, people } of visits)
    for (const member of people) {
      const looks = chance(rng, board.freshness);
      const puzzledBy = new Set(
        looks ? MEMBERS.filter((about) => readCard(hour, board, member, about)) : [],
      );
      for (const block of state.blocks) {
        if (block.status !== 'open' || !isWrittenOn(board, block)) continue;
        if (!looks) {
          if (block.needs === member) block.overlooked = true;
          continue;
        }
        // 食い違う札を見た人は、赤い札を信じきれないことがある
        const believes =
          knows(state, member, block) ||
          !puzzledBy.has(block.owner) ||
          chance(rng, BALANCE.confusion.believeChance);
        if (believes) learn(state, member, block);
        else if (block.needs === member) block.overload = 'confused';
      }
    }
}

/** 手順3 */
function ringAndon(hour: Hour): void {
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
function postToChat(hour: Hour): void {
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

/** 手順5。行くかどうかは、解ける人が知っていることだけで決める */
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

/** 全員の、まだ終わっていない仕事の時間 */
const workLeft = ({ members }: GameState): number =>
  MEMBERS.reduce((sum, member) => {
    const { cardHours, cardsDone, progress } = members[member];
    return sum + cardHours.slice(cardsDone).reduce((a, b) => a + b, 0) - progress;
  }, 0);

/** 手順6 */
function record({ state, rng, passed, events }: Hour): Omit<TickLog, 'workLeft'> {
  // ふりかえりの1時間は、全員が会議室にいる
  const isAtDesk = !events.some((e) => e.type === 'retro_held');
  return {
    members: forEachMember((member) => {
      const activity = activityOf(state, member);
      const { stuck, other } = BALANCE.standUpChance;
      return {
        activity,
        stoodUp: chance(rng, activity === 'stuck' ? stuck : other) && isAtDesk,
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

  const { kanban, andon, standup, evening, chat, progress } = state.tools;
  const { updateHours, freshUp, freshDown, freshMin, freshMax } = BALANCE.kanban;
  loseTime(state, overhead, 'kanban', updateHours * kanban.length);
  // 会を開くのは1枚目の前だけ。2枚目からは、会があっても見る習慣がつかない
  kanban.forEach((board, i) => {
    const change = i === 0 && (standup || evening) ? freshUp : freshDown;
    board.freshness = clamp(board.freshness + change, freshMin, freshMax);
  });

  if (chat) {
    const { readHours, attentionDown, attentionMin } = BALANCE.chat;
    loseTime(state, overhead, 'chat', readHours);
    chat.attention = Math.max(attentionMin, chat.attention + attentionDown);
  }
  if (progress) {
    loseTime(state, overhead, 'progress', BALANCE.progress.writeHours);
    for (const member of MEMBERS)
      if (openBlockOf(state, member))
        addTrust(state.members[member], BALANCE.progress.behindTrust);
  }

  const kinds = [standup || evening, kanban.length, andon.length, chat].filter(Boolean).length;
  const { from, hours, moreHours } = BALANCE.duplicate;
  if (kinds >= from) loseTime(state, overhead, 'duplicate', hours + (kinds - from) * moreHours);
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
    overhead: {
      standup: 0,
      evening: 0,
      retro: 0,
      gather: 0,
      kanban: 0,
      duplicate: 0,
      confusion: 0,
      andon: 0,
      chat: 0,
      progress: 0,
      move: 0,
      check: 0,
    },
    keptQuiet: new Set(),
    consideredRinging: new Set(),
    ringers: [],
    toldToday: new Set(),
    consideredPosting: new Set(),
    seen: forEachMember(() => []),
    puzzled: new Set(),
  };
  const { day } = before;
  const actions = [morning].flat().filter((a) => a.type !== 'none');
  applyActions(state, today.overhead, actions);

  const ticks = Array.from({ length: BALANCE.ticksPerDay }, (_, tick) => {
    const hour: Hour = {
      ...today,
      now: { day, tick },
      passed: forEachMember(() => []),
      events: [],
    };
    if (tick === 0 && state.tools.standup) holdMeeting(hour, 'standup');
    if (tick === BALANCE.evening.tick && state.tools.evening) holdMeeting(hour, 'evening');
    if (tick === BALANCE.retro.tick && state.tools.retro) holdRetro(hour);
    else if (BALANCE.walkTicks.some((t) => t === tick)) walk(hour);
    ringAndon(hour);
    postToChat(hour);
    goHelp(hour);
    const log = record(hour);
    spendHour(hour);
    return { ...log, workLeft: workLeft(state) };
  });
  closeDay(today);
  state.tools.retro = false;

  return {
    ...state,
    day: day + 1,
    history: [
      ...before.history,
      { day, actions: structuredClone(actions), check: null, ticks, overhead: today.overhead },
    ],
    rng: today.rng.state(),
  };
}
