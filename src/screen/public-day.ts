// 朝、昼、夕方の画面に見せてよいものだけを、シミュレーションの記録から抜き出す（SPEC.md 7.1）。
// 記録そのもの（DayLog や GameState）を読む画面のファイルは、ここだけにする。
// 実態（止まっているか、信頼、見えていない時間、block_started、card_done、自力で解けたこと）は、
// ここより先へ渡さない。

import { BALANCE, forEachMember, isSpotTool, MEMBERS } from '../sim/balance';
import type {
  BoardCard,
  DayLog,
  GameState,
  MemberId,
  Moment,
  Mood,
  MorningAction,
  SimEvent,
  SpotId,
} from '../sim/types';
import { assignIssues, weekOf, type Issue } from './words';

/** 書かれたままの札。実態と違っていても、そのことは示さない */
export interface PublicCard {
  status: 'ok' | 'stuck';
  cardsDone: number;
  issue: Issue | null;
  updatedAt: Moment;
}

export type PublicBoard = Record<MemberId, PublicCard | null>;

/** 置いてあるボード1枚と、その札 */
export interface PlacedBoard {
  spot: SpotId;
  cards: PublicBoard;
}

/** 全員で集まって、1人ずつ話す場 */
export type MeetingId = 'standup' | 'evening';

export interface HelpPair {
  helper: MemberId;
  owner: MemberId;
}

export type PublicEvent =
  /** 朝会か夕会での発言。issue が null なら「順調です」。elsewhere なら「別のボードに書きました」 */
  | { type: 'spoke'; member: MemberId; issue: Issue | null; elsewhere: boolean }
  /** 札が変わった。during は、いつ書かれたか */
  | {
      type: 'wrote';
      during: 'meeting' | 'walk' | 'hourEnd';
      member: MemberId;
      spot: SpotId;
      card: PublicCard;
    }
  | { type: 'rang'; member: MemberId; spot: SpotId; issue: Issue }
  | { type: 'posted'; member: MemberId; issue: Issue }
  /** about さんの札がボードごとに違うのを見て、首をかしげた */
  | { type: 'puzzled'; member: MemberId; about: MemberId; spot: SpotId }
  | ({ type: 'went_to_help' } & HelpPair)
  | ({ type: 'solved_together' } & HelpPair);

export interface PublicHour {
  people: Record<MemberId, { passed: SpotId[]; stoodUp: boolean }>;
  /** この時間に開く会。なければ null */
  meeting: MeetingId | null;
  /** この時間に、会議室でふりかえりを開くか */
  retro: boolean;
  events: PublicEvent[];
}

/** どこに何が置いてあるか。かんばんとあんどんは、置いた順 */
export interface PublicTools {
  kanban: readonly SpotId[];
  andon: readonly SpotId[];
  standup: boolean;
  evening: boolean;
  chat: boolean;
  progress: boolean;
  /** 今日、ふりかえりを開くか */
  retro: boolean;
}

const NO_TOOLS: PublicTools = {
  kanban: [],
  andon: [],
  standup: false,
  evening: false,
  chat: false,
  progress: false,
  retro: false,
};

/** 朝、操作を選ぶときに見えているもの */
export interface PublicMorning {
  day: number;
  /** 今朝できる操作の数 */
  limit: number;
  tools: PublicTools;
  boards: readonly PlacedBoard[];
  /** 前の日から続いている助け合い */
  helps: readonly HelpPair[];
  /** ニコニコカレンダーで見せる週。前の日がある週なので、月曜の朝は先週になる */
  moodWeek: number;
  /** その週の、前の日までに各自が貼った顔。実態と違っていても、そのことは示さない */
  moods: readonly { day: number; faces: Readonly<Record<MemberId, Mood>> }[];
}

export interface PublicDay {
  day: number;
  /** 朝の操作。した順 */
  actions: readonly MorningAction[];
  /** 近くで確かめた相手と時間 */
  check: { member: MemberId; tick: number } | null;
  /** 朝に何かをした日か、近くで確かめた日 */
  operated: boolean;
  tools: PublicTools;
  /** 朝の操作のあとのボード。置いた順 */
  boardsAtStart: readonly PlacedBoard[];
  /** 前の日から続いている助け合い */
  helpsAtStart: readonly HelpPair[];
  hours: PublicHour[];
}

const emptyBoard = (): PublicBoard => forEachMember(() => null);

export const isSamePair = (a: HelpPair, b: HelpPair) => a.helper === b.helper && a.owner === b.owner;
export const isInPair = ({ helper, owner }: HelpPair, member: MemberId) =>
  helper === member || owner === member;

/** 動かすか外すのは、置いた順の何番目か。1つだけなら from はないことがある */
const whichOne = (spots: readonly SpotId[], from: SpotId | undefined) =>
  from === undefined ? 0 : spots.indexOf(from);

export function toolsAfter(tools: PublicTools, action: MorningAction): PublicTools {
  if (action.type === 'none') return tools;
  if (action.type === 'hold') return { ...tools, retro: true };
  const { tool } = action;
  if (!isSpotTool(tool)) return { ...tools, [tool]: action.type === 'place' };
  const spots = tools[tool];
  switch (action.type) {
    case 'place':
    case 'add':
      return { ...tools, [tool]: 'spot' in action ? [...spots, action.spot] : spots };
    case 'move':
      return { ...tools, [tool]: spots.with(whichOne(spots, action.from), action.spot) };
    case 'remove':
      return { ...tools, [tool]: spots.toSpliced(whichOne(spots, action.from), 1) };
  }
}

export function boardsAfter(
  boards: readonly PlacedBoard[],
  action: MorningAction,
): readonly PlacedBoard[] {
  if (action.type === 'none' || action.tool !== 'kanban') return boards;
  const index = whichOne(
    boards.map((b) => b.spot),
    'from' in action ? action.from : undefined,
  );
  switch (action.type) {
    case 'place':
    case 'add':
      return [...boards, { spot: action.spot, cards: emptyBoard() }];
    case 'move':
      return boards.with(index, { ...boards[index]!, spot: action.spot });
    case 'remove':
      return boards.toSpliced(index, 1);
  }
}

/** 札を1枚書き換えたあとのボード */
export const boardsWith = (
  boards: readonly PlacedBoard[],
  { spot, member, card }: { spot: SpotId; member: MemberId; card: PublicCard },
): readonly PlacedBoard[] =>
  boards.map((b) => (b.spot === spot ? { ...b, cards: { ...b.cards, [member]: card } } : b));

/** その時間に開く会 */
function meetingAt(tools: PublicTools, tick: number): MeetingId | null {
  if (tools.standup && tick === 0) return 'standup';
  return tools.evening && tick === BALANCE.evening.tick ? 'evening' : null;
}

function publicEvents(
  events: readonly SimEvent[],
  now: Moment,
  meeting: MeetingId | null,
  blocks: GameState['blocks'],
  issues: ReadonlyMap<string, Issue>,
): PublicEvent[] {
  const result: PublicEvent[] = [];
  if (meeting) {
    const type = meeting === 'standup' ? 'said_at_standup' : 'said_at_evening';
    for (const member of MEMBERS) {
      const said = events.find((e) => e.type === type && e.owner === member);
      const issue = said && 'blockId' in said ? issues.get(said.blockId!)! : null;
      const elsewhere = events.some((e) => e.type === 'said_elsewhere' && e.owner === member);
      result.push({ type: 'spoke', member, issue, elsewhere });
    }
  }

  let hourEnded = false;
  const publicCard = (card: Omit<BoardCard, 'updatedAt'>): PublicCard => ({
    status: card.status,
    cardsDone: card.cardsDone,
    issue: card.blockId ? issues.get(card.blockId)! : null,
    updatedAt: now,
  });
  for (const e of events) {
    if (e.type === 'card_updated') {
      const during = hourEnded ? 'hourEnd' : meeting ? 'meeting' : 'walk';
      result.push({ type: 'wrote', during, member: e.member, spot: e.spot, card: publicCard(e) });
    } else if (e.type === 'andon_rung') {
      result.push({ type: 'rang', member: e.owner, spot: e.spot, issue: issues.get(e.blockId)! });
    } else if (e.type === 'chat_posted') {
      result.push({ type: 'posted', member: e.owner, issue: issues.get(e.blockId)! });
    } else if (e.type === 'puzzled') {
      result.push({ type: 'puzzled', member: e.member, about: e.about, spot: e.spot });
    } else if (e.type === 'help_started') {
      result.push({ type: 'went_to_help', helper: e.helper, owner: e.owner });
    } else if (e.type === 'solved') {
      // 解けたあとの札は、時間の終わりに書き換わる
      hourEnded = true;
      const helper = blocks.find((b) => b.id === e.blockId)!.needs;
      if (e.by === 'help') result.push({ type: 'solved_together', helper, owner: e.owner });
    }
  }
  return result;
}

/** 記録を1日目から順にたどり、日ごとに見せてよい形にする */
function* replay({ history, blocks, morningLimit }: GameState): Generator<PublicDay, PublicMorning> {
  const issues = assignIssues(blocks);
  let tools = NO_TOOLS;
  let boards: readonly PlacedBoard[] = [];
  let helps: readonly HelpPair[] = [];

  const hoursOf = (log: DayLog) =>
    log.ticks.map(
      ({ members, events }, tick): PublicHour => ({
        people: forEachMember((m) => ({
          passed: members[m].passed,
          stoodUp: members[m].stoodUp,
        })),
        meeting: meetingAt(tools, tick),
        retro: tools.retro && tick === BALANCE.retro.tick,
        events: publicEvents(
          events,
          { day: log.day, tick },
          meetingAt(tools, tick),
          blocks,
          issues,
        ),
      }),
    );

  for (const log of history) {
    tools = log.actions.reduce(toolsAfter, tools);
    boards = log.actions.reduce(boardsAfter, boards);
    const hours = hoursOf(log);
    yield {
      day: log.day,
      actions: log.actions,
      check: log.check,
      operated: log.actions.length > 0 || log.check !== null,
      tools,
      boardsAtStart: boards,
      helpsAtStart: helps,
      hours,
    };
    for (const e of hours.flatMap((h) => h.events)) {
      if (e.type === 'wrote') boards = boardsWith(boards, e);
      if (e.type === 'went_to_help') helps = [...helps, { helper: e.helper, owner: e.owner }];
      if (e.type === 'solved_together') helps = helps.filter((h) => !isSamePair(h, e));
    }
    // ふりかえりは、開いた日だけ
    tools = { ...tools, retro: false };
  }
  const day = history.length + 1;
  const moodWeek = weekOf(Math.max(1, day - 1));
  const moods = history
    .filter((log) => weekOf(log.day) === moodWeek)
    .map((log) => ({ day: log.day, faces: log.moods }));
  return { day, limit: morningLimit, tools, boards, helps, moodWeek, moods };
}

/** day 日目を、昼と夕方の画面に見せてよい形にする */
export function publicDay(state: GameState, day: number): PublicDay {
  for (const view of replay(state)) if (view.day === day) return view;
  throw new Error(`${day}日目は、まだ進めていません`);
}

/** これから始まる日の朝に、見えているもの */
export function publicMorning(state: GameState): PublicMorning {
  const days = replay(state);
  for (;;) {
    const step = days.next();
    if (step.done) return step.value;
  }
}
