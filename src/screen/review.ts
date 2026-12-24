// 答え合わせと結果のために、隠れていた実態を1週間ぶんにまとめる（SPEC.md 7.6、7.7）。
// 実態を読むので、朝、昼、夕方の画面からは使わない。

import { wasOpenAt } from '../sim';
import { BALANCE, forEachMember, MEMBERS } from '../sim/balance';
import type {
  Activity,
  DayLog,
  GameState,
  HiddenBlock,
  HiddenCause,
  MemberId,
  Moment,
  OverheadKind,
  Overload,
} from '../sim/types';
import { publicDay, type PublicTools } from './public-day';
import { assignIssues, type Issue } from './words';

export type Week = 1 | 2;

/** 1週間の時間。5日 × 8時間 */
export const WEEK_HOURS = BALANCE.daysPerWeek * BALANCE.ticksPerDay;
/** 見えていない時間がこれ以上続いたら、一瞬止まってことばを添える */
export const LONG_GAP_HOURS = 3;

/** 答え合わせで分けて見せる理由。5章の理由に、場が多すぎて伝わらなかったことを加えたもの */
export type Cause = HiddenCause | Overload;

/** 見えていなかった理由。同じ理由でも、札に書いてあったかでことばが変わる */
export interface Reason {
  cause: Cause;
  onBoard: boolean;
}

/** 場が多すぎて伝わらなかったのなら、そのことを理由にする */
const causeOf = ({ cause, overload }: HiddenBlock): Cause => overload ?? cause;

/** 週の始まりからの時間。to は含まない */
export interface Span {
  from: number;
  to: number;
}

/** 止まっているあいだ、解ける人に見えていたか */
export interface Sight extends Span {
  /** 止まり始めた時間。前の週のこともある */
  since: Moment;
  /** 見えていなかった理由。見えていれば null */
  reason: Reason | null;
}

/** 見えていない時間が、長く続いたところ */
export interface Gap extends Sight {
  member: MemberId;
  reason: Reason;
}

/** その週に止まっていた困りごと */
export interface Trouble {
  owner: MemberId;
  issue: Issue;
  since: Moment;
  /** この週に、解けないままだった時間 */
  openHours: number;
  hiddenHours: number;
  reason: Reason | null;
  /** この週のうちにどう終わったか */
  end: 'help' | 'alone' | 'open';
}

/** 残りの仕事の減り方。始まる前から、その週の終わりまで */
export interface Burndown {
  /** 始まる前の、全員の仕事の時間 */
  total: number;
  /** 1時間ごとの、本当の残り。先頭は始まる前 */
  left: number[];
  /** 1時間ごとの、解ける人に見えていなかった困りごとの数 */
  hidden: number[];
  /** 日ごとの、夕方までに終わったカードの枚数 */
  cardsDone: number[];
}

export interface WeekReview {
  week: Week;
  burndown: Burndown;
  /** その週の終わりに置いてあった場 */
  tools: PublicTools;
  people: Record<
    MemberId,
    {
      /** 本当の動き */
      activity: (Span & { kind: Activity })[];
      sight: Sight[];
    }
  >;
  gaps: Gap[];
  troubles: Trouble[];
  hidden: Record<Cause, number>;
  /** 全員の合計時間 */
  overhead: Record<OverheadKind, number>;
}

/** 5章の判定順。同じ長さなら、上にあるものを選ぶ */
export const CAUSES: readonly Cause[] = [
  'no_place',
  'unnoticed',
  'ignored',
  'confused',
  'stale',
  'no_chance',
  'unsaid',
];
export const OVERHEADS: readonly OverheadKind[] = [
  'standup',
  'evening',
  'retro',
  'gather',
  'kanban',
  'confusion',
  'duplicate',
  'andon',
  'chat',
  'progress',
  'move',
  'check',
];

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
export const totalOf = (hours: Record<string, number>) => sum(Object.values(hours));

/** いちばん長かった理由。見えていない時間がなければ null */
export function longestCause(hidden: Record<Cause, number>): Cause | null {
  const longest = CAUSES.reduce((a, b) => (hidden[b] > hidden[a] ? b : a));
  return hidden[longest] > 0 ? longest : null;
}

export const addHidden = (a: WeekReview['hidden'], b: WeekReview['hidden']) =>
  Object.fromEntries(CAUSES.map((c) => [c, a[c] + b[c]])) as WeekReview['hidden'];

/** 続いているあいだの理由を1つにまとめる。いちばん長かった理由と、そのときの札の様子 */
function mainReason(hours: readonly HiddenBlock[]): Reason | null {
  const count = (cause: Cause) => hours.filter((h) => causeOf(h) === cause).length;
  const cause = longestCause(
    Object.fromEntries(CAUSES.map((c) => [c, count(c)])) as WeekReview['hidden'],
  );
  if (!cause) return null;
  const same = hours.filter((h) => causeOf(h) === cause);
  return { cause, onBoard: same.filter((h) => h.onBoard).length * 2 > same.length };
}

/** 同じものが続くところを、ひとつながりにまとめる。null のところは空ける */
function spansOf<T>(cells: readonly (T | null)[]): (Span & { kind: T })[] {
  const spans: (Span & { kind: T })[] = [];
  cells.forEach((kind, hour) => {
    if (kind === null) return;
    const last = spans.at(-1);
    if (last?.to === hour && last.kind === kind) last.to++;
    else spans.push({ from: hour, to: hour + 1, kind });
  });
  return spans;
}

/** 詰まりは時間の終わりに起きるので、止まって過ごすのは次の時間から */
const hourAfter = ({ day, tick }: Moment): Moment =>
  tick + 1 < BALANCE.ticksPerDay ? { day, tick: tick + 1 } : { day: day + 1, tick: 0 };

/**
 * 予定では、1日の余裕をみて、最後の日の前の夕方までに終える。
 * 10日ちょうどで終える線にすると、あとで間に合わなくなる進め方でも、1週目は予定より先に見えてしまう
 */
export const PLAN_HOURS = (BALANCE.days - 1) * BALANCE.ticksPerDay;

/** 始まる前から hour 時間たったときの、予定の残り。毎日同じだけ減っていく */
export const planAt = (total: number, hour: number) => total * Math.max(0, 1 - hour / PLAN_HOURS);

function burndownUntil(state: GameState, week: Week): Burndown {
  const logs = state.history.slice(0, week * BALANCE.daysPerWeek);
  const ticks = logs.flatMap((log) => log.ticks);
  const total = sum(MEMBERS.flatMap((m) => state.members[m].cardHours));
  let done = 0;
  return {
    total,
    left: [total, ...ticks.map((tick) => tick.workLeft)],
    hidden: ticks.map((tick) => tick.hidden.length),
    cardsDone: logs.map((log) => {
      done += log.ticks.flatMap((t) => t.events).filter((e) => e.type === 'card_done').length;
      return done;
    }),
  };
}

export function reviewWeek(state: GameState, week: Week): WeekReview {
  const logs = state.history.filter((d) => Math.ceil(d.day / BALANCE.daysPerWeek) === week);
  const hours = logs.flatMap((log) => log.ticks.map((tick, i) => ({ at: { day: log.day, tick: i }, tick })));
  const issues = assignIssues(state.blocks);
  const hiddenOf = (blockId: string) =>
    hours.map(({ tick }) => tick.hidden.find((h) => h.blockId === blockId) ?? null);

  const gaps: Gap[] = [];
  const troubles: Trouble[] = [];
  const reviewMember = (member: MemberId): WeekReview['people'][MemberId] => {
    const sight: WeekReview['people'][MemberId]['sight'] = [];
    for (const block of state.blocks.filter((b) => b.owner === member && b.startedAt)) {
      const open = hours.map(({ at }) => wasOpenAt(block, at));
      if (!open.includes(true)) continue;
      const hidden = hiddenOf(block.id);
      const since = hourAfter(block.startedAt!);
      const cells = open.map((isOpen, i) => (isOpen ? (hidden[i] ? 'hidden' : 'seen') : null));
      for (const { from, to, kind } of spansOf(cells)) {
        const reason =
          kind === 'hidden' ? mainReason(hidden.slice(from, to).filter((h) => h !== null)) : null;
        sight.push({ from, to, since, reason });
        if (reason && to - from >= LONG_GAP_HOURS) gaps.push({ member, from, to, since, reason });
      }
      const seenHidden = hidden.filter((h) => h !== null);
      const solvedThisWeek = block.solvedAt && block.solvedAt.day <= logs.at(-1)!.day;
      troubles.push({
        owner: member,
        issue: issues.get(block.id)!,
        since,
        openHours: open.filter(Boolean).length,
        hiddenHours: seenHidden.length,
        reason: mainReason(seenHidden),
        end: solvedThisWeek ? block.solvedBy! : 'open',
      });
    }
    return {
      activity: spansOf(hours.map(({ tick }) => tick.members[member].activity)),
      sight: sight.sort((a, b) => a.from - b.from),
    };
  };
  const people = forEachMember(reviewMember);

  const hiddenHours = (cause: Cause) =>
    sum(hours.map(({ tick }) => tick.hidden.filter((h) => causeOf(h) === cause).length));
  const overheadHours = (kind: OverheadKind) => sum(logs.map((log: DayLog) => log.overhead[kind]));
  return {
    week,
    burndown: burndownUntil(state, week),
    tools: publicDay(state, logs.at(-1)!.day).tools,
    people,
    gaps: gaps.sort(
      (a, b) => a.to - b.to || MEMBERS.indexOf(a.member) - MEMBERS.indexOf(b.member),
    ),
    troubles: troubles.sort(
      (a, b) => a.since.day - b.since.day || a.since.tick - b.since.tick,
    ),
    hidden: Object.fromEntries(CAUSES.map((c) => [c, hiddenHours(c)])) as WeekReview['hidden'],
    overhead: Object.fromEntries(
      OVERHEADS.map((k) => [k, overheadHours(k)]),
    ) as WeekReview['overhead'],
  };
}

// ---- 描く時計 ----

/** 止まるところを除いて、1週間を描く秒数 */
export const DRAW_SECONDS = 10;
/** ことばを読むために止まる秒数 */
export const PAUSE_SECONDS = 1.8;

export interface DrawState {
  /** ここまで描いた。週の始まりからの時間 */
  hour: number;
  /** 最後にことばを添えたところ。描き進めているあいだも、次に止まるまで残す */
  gap: Gap | null;
  /** ことばを読むために止まっているか */
  paused: boolean;
  done: boolean;
}

/** 描き始めてから seconds 秒たったときの様子。gaps は終わる順に並んでいること */
export function drawAt(gaps: readonly Gap[], seconds: number): DrawState {
  let waited = 0;
  let last: Gap | null = null;
  for (const gap of gaps) {
    const reached = (gap.to / WEEK_HOURS) * DRAW_SECONDS + waited;
    if (seconds < reached) break;
    if (seconds < reached + PAUSE_SECONDS) return { hour: gap.to, gap, paused: true, done: false };
    waited += PAUSE_SECONDS;
    last = gap;
  }
  const hour = Math.min(WEEK_HOURS, ((seconds - waited) / DRAW_SECONDS) * WEEK_HOURS);
  return { hour, gap: last, paused: false, done: hour >= WEEK_HOURS };
}
