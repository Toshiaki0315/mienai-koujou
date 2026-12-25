// 朝、昼、夕方の画面に見せてよいものだけを、シミュレーションの記録から抜き出す（SPEC.md 7.1）。
// 記録そのもの（DayLog や GameState）を読む画面のファイルは、ここだけにする。
// 実態（止まっているか、信頼、見えていない時間、block_started、card_done、自力で解けたこと）は、
// ここより先へ渡さない。

import { BALANCE, forEachMember, isSpotTool, MEMBERS } from '../sim/balance';
import type {
  BoardCard,
  ChallengeId,
  DayLog,
  GameState,
  MemberId,
  Moment,
  Mood,
  MorningAction,
  RetroNote,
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

/** 鳴ったまま、まだ灯りがついているあんどん。member は鳴らした人 */
export interface Lamp {
  spot: SpotId;
  member: MemberId;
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
  /** 鳴らした人の困りごとが片付いて、灯りが消えた。札の書き直しと同じく、どう解けたかは示さない */
  | { type: 'lamp_off'; member: MemberId }
  | { type: 'posted'; member: MemberId; issue: Issue }
  /** about さんの札がボードごとに違うのを見て、首をかしげた */
  | { type: 'puzzled'; member: MemberId; about: MemberId; spot: SpotId }
  | ({ type: 'went_to_help' } & HelpPair)
  /** 出張で離れ、前の日からの助け合いが途切れた */
  | ({ type: 'cut_off' } & HelpPair)
  | ({ type: 'solved_together' } & HelpPair);

export interface PublicHour {
  people: Record<MemberId, { passed: SpotId[]; stoodUp: boolean }>;
  /** この時間に開く会。なければ null */
  meeting: MeetingId | null;
  /** この時間に開いたふりかえりで、全員で考えたこと。開かなければ null */
  retro: RetroNote | null;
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

/** 2週目の出来事。人が代わりにどこを通るようになったかは、昼を見て気づいてもらう */
export type PublicIncident =
  | { type: 'detour'; spot: SpotId }
  | { type: 'trip'; member: MemberId; until: number }
  | { type: 'novelty' };

/** その日の、工場の事情 */
export interface PublicSituation {
  /** 何期目か。続けて遊ぶたびに1つ増える */
  term: number;
  challenge: ChallengeId;
  /** 起きる日の朝までは null */
  incident: PublicIncident | null;
  /** 出張していて、今日はいない人 */
  away: readonly MemberId[];
}

/** ニコニコカレンダー1週間ぶん。null は、貼っていない */
export interface PublicMoods {
  week: number;
  days: readonly { day: number; faces: Readonly<Record<MemberId, Mood | null>> }[];
}

/** ふりかえりで考えたことと、開いた日 */
export interface HeldRetro {
  day: number;
  note: RetroNote;
}

/** 朝、操作を選ぶときに見えているもの */
export interface PublicMorning extends PublicSituation {
  day: number;
  /** 今朝できる操作の数 */
  limit: number;
  tools: PublicTools;
  boards: readonly PlacedBoard[];
  /** 前の日から、灯りがついたままのあんどん */
  lamps: readonly Lamp[];
  /** 前の日から続いている助け合い */
  helps: readonly HelpPair[];
  /**
   * 前の日までに各自が貼った顔。前の日がある週を見せるので、月曜の朝は先週の分になる。
   * 実態と違っていても、そのことは示さない
   */
  moods: PublicMoods;
  /** いちばん新しいふりかえりで考えたこと。まだ開いていなければ null */
  lastRetro: HeldRetro | null;
}

export interface PublicDay extends PublicSituation {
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
  /** 前の日から、灯りがついたままのあんどん */
  lampsAtStart: readonly Lamp[];
  /** 前の日から続いている助け合い */
  helpsAtStart: readonly HelpPair[];
  hours: PublicHour[];
  /** 前の日までに、助け合いで解けた組。日ごとに分ける */
  solvedBefore: readonly SolvedDay[];
  /** その週の、この日の夕方までに各自が貼った顔。夕方に見せる */
  moods: PublicMoods;
}

/** その日に、助け合いで解けた組 */
export interface SolvedDay {
  pairs: readonly HelpPair[];
  /** 朝に何かをした日か、近くで確かめた日 */
  operated: boolean;
}

export const solvedIn = (hours: readonly PublicHour[]): HelpPair[] =>
  hours
    .flatMap((h) => h.events)
    .filter((e) => e.type === 'solved_together')
    .map(({ helper, owner }) => ({ helper, owner }));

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

/** 朝の操作のあとも、ついている灯り。あんどんを動かすか外すと消える */
export function lampsAfter(
  lamps: readonly Lamp[],
  { andon }: PublicTools,
  action: MorningAction,
): readonly Lamp[] {
  if ((action.type !== 'move' && action.type !== 'remove') || action.tool !== 'andon') return lamps;
  const gone = andon[whichOne(andon, action.from)];
  return lamps.filter((l) => l.spot !== gone);
}

/** member が spot で鳴らして、灯りがついたあと。spot が null なら、その人の灯りが消えたあと */
export function lampsWith(
  lamps: readonly Lamp[],
  { member, spot }: { member: MemberId; spot: SpotId | null },
): readonly Lamp[] {
  if (!spot) return lamps.filter((l) => l.member !== member);
  const isLit = lamps.some((l) => l.member === member && l.spot === spot);
  return isLit ? lamps : [...lamps, { spot, member }];
}

/** 札を1枚書き換えたあとのボード */
export const boardsWith = (
  boards: readonly PlacedBoard[],
  { spot, member, card }: { spot: SpotId; member: MemberId; card: PublicCard },
): readonly PlacedBoard[] =>
  boards.map((b) => (b.spot === spot ? { ...b, cards: { ...b.cards, [member]: card } } : b));

/** その日の夕方のボード */
export const boardsAtEvening = ({ boardsAtStart, hours }: PublicDay): readonly PlacedBoard[] =>
  hours
    .flatMap((h) => h.events)
    .filter((e) => e.type === 'wrote')
    .reduce(boardsWith, boardsAtStart);

const retroIn = (events: readonly SimEvent[]): RetroNote | null =>
  events.find((e) => e.type === 'retro_held')?.note ?? null;

/** その日までに、最後に開いたふりかえり */
function retroAfter(last: HeldRetro | null, { day, ticks }: DayLog): HeldRetro | null {
  const note = retroIn(ticks.flatMap((t) => t.events));
  return note ? { day, note } : last;
}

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
  away: readonly MemberId[],
): PublicEvent[] {
  const result: PublicEvent[] = [];
  if (meeting) {
    const type = meeting === 'standup' ? 'said_at_standup' : 'said_at_evening';
    for (const member of MEMBERS.filter((m) => !away.includes(m))) {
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
    } else if (e.type === 'andon_off') {
      result.push({ type: 'lamp_off', member: e.owner });
    } else if (e.type === 'chat_posted') {
      result.push({ type: 'posted', member: e.owner, issue: issues.get(e.blockId)! });
    } else if (e.type === 'puzzled') {
      result.push({ type: 'puzzled', member: e.member, about: e.about, spot: e.spot });
    } else if (e.type === 'help_started') {
      result.push({ type: 'went_to_help', helper: e.helper, owner: e.owner });
    } else if (e.type === 'help_cut_off') {
      result.push({ type: 'cut_off', helper: e.helper, owner: e.owner });
    } else if (e.type === 'solved') {
      // 解けたあとの札は、時間の終わりに書き換わる
      hourEnded = true;
      const helper = blocks.find((b) => b.id === e.blockId)!.needs;
      if (e.by === 'help') result.push({ type: 'solved_together', helper, owner: e.owner });
    }
  }
  return result;
}

/** その日の朝に知らせてよい、工場の事情 */
function situationOn({ term, factory }: GameState, day: number): PublicSituation {
  const { challenge, incident } = factory;
  const calm = { term, challenge, incident: null, away: [] };
  if (!incident || day < BALANCE.incident.day) return calm;
  if (incident.type === 'detour')
    return { ...calm, incident: { type: 'detour', spot: incident.from } };
  if (incident.type === 'novelty') return { ...calm, incident: { type: 'novelty' } };
  const { member, until } = incident;
  return {
    ...calm,
    incident: { type: 'trip', member, until },
    away: day <= until ? [member] : [],
  };
}

/** day の日の夕方までに貼った、その週の顔 */
function moodsUntil(history: readonly DayLog[], day: number): PublicMoods {
  const week = weekOf(day);
  return {
    week,
    days: history
      .filter((log) => weekOf(log.day) === week && log.day <= day)
      .map((log) => ({ day: log.day, faces: log.moods })),
  };
}

/** 記録を1日目から順にたどり、日ごとに見せてよい形にする */
function* replay(state: GameState): Generator<PublicDay, PublicMorning> {
  const { term, earlier, history, blocks, morningLimit } = state;
  const issues = assignIssues(blocks, term);
  const { kanban, andon, standup, evening, chat, progress } = state.factory;
  let tools: PublicTools = { kanban, andon, standup, evening, chat, progress, retro: false };
  let boards: readonly PlacedBoard[] = kanban.map((spot) => ({ spot, cards: emptyBoard() }));
  let lamps: readonly Lamp[] = [];
  let helps: readonly HelpPair[] = [];
  let lastRetro = earlier.reduce(retroAfter, null);
  const solvedBefore: SolvedDay[] = [];

  const hoursOf = (log: DayLog) =>
    log.ticks.map(
      ({ members, events }, tick): PublicHour => ({
        people: forEachMember((m) => ({
          passed: members[m].passed,
          stoodUp: members[m].stoodUp,
        })),
        meeting: meetingAt(tools, tick),
        retro: retroIn(events),
        events: publicEvents(
          events,
          { day: log.day, tick },
          meetingAt(tools, tick),
          blocks,
          issues,
          situationOn(state, log.day).away,
        ),
      }),
    );

  for (const log of history) {
    for (const action of log.actions) {
      lamps = lampsAfter(lamps, tools, action);
      tools = toolsAfter(tools, action);
    }
    boards = log.actions.reduce(boardsAfter, boards);
    const hours = hoursOf(log);
    const operated = log.actions.length > 0 || log.check !== null;
    const cutOff = hours.flatMap((h) => h.events).filter((e) => e.type === 'cut_off');
    helps = helps.filter((h) => !cutOff.some((e) => isSamePair(h, e)));
    yield {
      ...situationOn(state, log.day),
      day: log.day,
      actions: log.actions,
      check: log.check,
      operated,
      tools,
      boardsAtStart: boards,
      lampsAtStart: lamps,
      helpsAtStart: helps,
      hours,
      solvedBefore: [...solvedBefore],
      moods: moodsUntil(history, log.day),
    };
    solvedBefore.push({ pairs: solvedIn(hours), operated });
    for (const e of hours.flatMap((h) => h.events)) {
      if (e.type === 'wrote') boards = boardsWith(boards, e);
      if (e.type === 'rang') lamps = lampsWith(lamps, e);
      if (e.type === 'lamp_off') lamps = lampsWith(lamps, { member: e.member, spot: null });
      if (e.type === 'went_to_help') helps = [...helps, { helper: e.helper, owner: e.owner }];
      if (e.type === 'solved_together') helps = helps.filter((h) => !isSamePair(h, e));
    }
    lastRetro = retroAfter(lastRetro, log);
    // ふりかえりは、開いた日だけ
    tools = { ...tools, retro: false };
  }
  const day = history.length + 1;
  // 続けて遊んでいれば、始まりの月曜の朝にも、先週の分がある
  const moods =
    day === 1 && earlier.length
      ? moodsUntil(earlier, earlier.at(-1)!.day)
      : moodsUntil(history, Math.max(1, day - 1));
  const situation = situationOn(state, day);
  return { ...situation, day, limit: morningLimit, tools, boards, lamps, helps, moods, lastRetro };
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
