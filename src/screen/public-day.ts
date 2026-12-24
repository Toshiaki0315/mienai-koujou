// 朝、昼、夕方の画面に見せてよいものだけを、シミュレーションの記録から抜き出す（SPEC.md 7.1）。
// 記録そのもの（DayLog や GameState）を読む画面のファイルは、ここだけにする。
// 実態（止まっているか、信頼、見えていない時間、block_started、card_done、自力で解けたこと）は、
// ここより先へ渡さない。

import { MEMBERS } from '../sim/balance';
import type {
  BoardCard,
  DayLog,
  GameState,
  MemberId,
  Moment,
  MorningAction,
  SimEvent,
  SpotId,
} from '../sim/types';
import { assignIssues, type Issue } from './words';

/** 書かれたままの札。実態と違っていても、そのことは示さない */
export interface PublicCard {
  status: 'ok' | 'stuck';
  cardsDone: number;
  issue: Issue | null;
  updatedAt: Moment;
}

export type PublicBoard = Record<MemberId, PublicCard | null>;

export interface HelpPair {
  helper: MemberId;
  owner: MemberId;
}

export type PublicEvent =
  /** 朝会での発言。issue が null なら「順調です」 */
  | { type: 'spoke'; member: MemberId; issue: Issue | null }
  /** 札が変わった。during は、いつ書かれたか */
  | { type: 'wrote'; during: 'standup' | 'walk' | 'hourEnd'; member: MemberId; card: PublicCard }
  | { type: 'rang'; member: MemberId; issue: Issue }
  | ({ type: 'went_to_help' } & HelpPair)
  | ({ type: 'solved_together' } & HelpPair);

export interface PublicHour {
  people: Record<MemberId, { passed: SpotId[]; stoodUp: boolean }>;
  events: PublicEvent[];
}

/** どこに何が置いてあるか */
export interface PublicTools {
  kanban: SpotId | null;
  standup: boolean;
  andon: SpotId | null;
}

/** 朝、操作を選ぶときに見えているもの */
export interface PublicMorning {
  day: number;
  tools: PublicTools;
  board: PublicBoard | null;
  /** 前の日から続いている助け合い */
  help: HelpPair | null;
}

export interface PublicDay {
  day: number;
  action: MorningAction;
  /** 近くで確かめた相手と時間 */
  check: { member: MemberId; tick: number } | null;
  /** 朝に何かをした日か、近くで確かめた日 */
  operated: boolean;
  tools: PublicTools;
  /** 朝の操作のあとのボード。なければ null */
  boardAtStart: PublicBoard | null;
  /** 前の日から続いている助け合い */
  helpAtStart: HelpPair | null;
  hours: PublicHour[];
}

const emptyBoard = (): PublicBoard => ({ sato: null, tanaka: null, suzuki: null });

export function toolsAfter(tools: PublicTools, action: MorningAction): PublicTools {
  if (action.type === 'none') return tools;
  if (action.tool === 'standup') return { ...tools, standup: action.type === 'place' };
  return { ...tools, [action.tool]: action.type === 'remove' ? null : action.spot };
}

export function boardAfter(board: PublicBoard | null, action: MorningAction): PublicBoard | null {
  if (action.type === 'none' || action.tool !== 'kanban' || action.type === 'move') return board;
  return action.type === 'place' ? emptyBoard() : null;
}

function publicEvents(
  events: readonly SimEvent[],
  now: Moment,
  hasStandup: boolean,
  blocks: GameState['blocks'],
  issues: ReadonlyMap<string, Issue>,
): PublicEvent[] {
  const result: PublicEvent[] = [];
  if (hasStandup) {
    for (const member of MEMBERS) {
      const said = events.find((e) => e.type === 'said_at_standup' && e.owner === member);
      const issue = said?.type === 'said_at_standup' ? issues.get(said.blockId)! : null;
      result.push({ type: 'spoke', member, issue });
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
      const during = hourEnded ? 'hourEnd' : hasStandup ? 'standup' : 'walk';
      result.push({ type: 'wrote', during, member: e.member, card: publicCard(e) });
    } else if (e.type === 'andon_rung') {
      result.push({ type: 'rang', member: e.owner, issue: issues.get(e.blockId)! });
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
function* replay({ history, blocks }: GameState): Generator<PublicDay, PublicMorning> {
  const issues = assignIssues(blocks);
  let tools: PublicTools = { kanban: null, standup: false, andon: null };
  let board: PublicBoard | null = null;
  let help: HelpPair | null = null;

  const hoursOf = (log: DayLog) =>
    log.ticks.map(
      ({ members, events }, tick): PublicHour => ({
        people: {
          sato: { passed: members.sato.passed, stoodUp: members.sato.stoodUp },
          tanaka: { passed: members.tanaka.passed, stoodUp: members.tanaka.stoodUp },
          suzuki: { passed: members.suzuki.passed, stoodUp: members.suzuki.stoodUp },
        },
        events: publicEvents(
          events,
          { day: log.day, tick },
          tools.standup && tick === 0,
          blocks,
          issues,
        ),
      }),
    );

  for (const log of history) {
    tools = toolsAfter(tools, log.action);
    board = boardAfter(board, log.action);
    const hours = hoursOf(log);
    yield {
      day: log.day,
      action: log.action,
      check: log.check,
      operated: log.action.type !== 'none' || log.check !== null,
      tools,
      boardAtStart: board,
      helpAtStart: help,
      hours,
    };
    for (const e of hours.flatMap((h) => h.events)) {
      if (e.type === 'wrote' && board) board = { ...board, [e.member]: e.card };
      if (e.type === 'went_to_help') help = { helper: e.helper, owner: e.owner };
      if (e.type === 'solved_together') help = null;
    }
  }
  return { day: history.length + 1, tools, board, help };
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
