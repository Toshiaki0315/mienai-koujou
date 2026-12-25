// 1日と1時間を進めるあいだに使うものと、どの手順でも使う小さな決まり（SPEC.md 4.3）

import { BALANCE, OWN_SPOT } from './balance';
import { isAway } from './factory';
import { isOnBoard, isWrittenOn } from './hidden';
import type { Ledger } from './overhead';
import type { Rng } from './rng';
import type {
  Block,
  Board,
  DayLog,
  GameState,
  HeardFrom,
  MemberId,
  Moment,
  SpotId,
  TickLog,
} from './types';

/** 1日を進めるあいだだけ使うもの。Hour と中身を共有するので、項目を代入し直さない */
export interface Today extends Ledger {
  readonly rng: Rng;
  /** 昨日までの記録と、今日ここまでの記録。ふりかえりで、本人が思い出すために使う */
  readonly history: readonly DayLog[];
  readonly ticks: TickLog[];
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
  /** 今日、気づいている困りごとで止まっていた時間 */
  readonly troubledHours: Record<MemberId, number>;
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
  /** 見たときに書いてあった、最終更新。このあと書き直されても、見た人は知らない */
  updatedAt: Moment;
}

/** 1時間ぶん */
export interface Hour extends Today {
  now: Moment;
  passed: Record<MemberId, SpotId[]>;
  events: TickLog['events'];
  /** この時間に、朝会か夕会で全員が集まった場所。会がなければ null */
  gathered: SpotId | null;
  /** 全員が会議室でふりかえりをしている時間か。ほかのことは、すべて止まる */
  isRetro: boolean;
}

export const chance = (rng: Rng, probability: number) => rng.next() < probability;

export const openBlockOf = (state: GameState, member: MemberId) =>
  state.blocks.find((b) => b.owner === member && b.status === 'open');

/** 本人が気づいている、まだ解けていない詰まり */
export function noticedBlockOf(state: GameState, member: MemberId): Block | undefined {
  const block = openBlockOf(state, member);
  return block?.noticed ? block : undefined;
}

export const helpOf = (state: GameState, member: MemberId) =>
  state.helps.find((h) => h.owner === member || h.helper === member);

export const knows = (state: GameState, member: MemberId, block: Block) =>
  state.members[member].knows.includes(block.id);

/** member が、その詰まりを知る。一度知ったら忘れない */
export function learn(hour: Hour, member: MemberId, block: Block, from: HeardFrom): void {
  if (knows(hour.state, member, block)) return;
  hour.state.members[member].knows.push(block.id);
  if (member !== block.owner)
    hour.events.push({ type: 'learned', blockId: block.id, member, ...from });
}

/** 本人が、止まっていることに気づく */
export function realize(hour: Hour, block: Block): void {
  if (block.noticed) return;
  block.noticed = true;
  block.noticedAt = { ...hour.now };
  hour.events.push({ type: 'noticed', blockId: block.id, owner: block.owner });
}

export const isAt = (hour: Hour, member: MemberId, spot: SpotId) =>
  !isAway(hour.state, member) &&
  (OWN_SPOT[member] === spot || hour.passed[member].includes(spot));

/** 自分の札を書く。block を渡せば「止まり」、null なら「順調」 */
export function writeCard(hour: Hour, board: Board, member: MemberId, block: Block | null): void {
  const card = {
    status: block ? ('stuck' as const) : ('ok' as const),
    cardsDone: hour.state.members[member].cardsDone,
    blockId: block?.id ?? null,
  };
  board.cards[member] = { ...card, updatedAt: { ...hour.now } };
  hour.events.push({ type: 'card_updated', member, spot: board.spot, ...card });
}

/** 別のボードにもう書いたので、このボードの前では出さずに済ませるか */
export const leavesToOther = ({ state, rng }: Hour, board: Board, block: Block) =>
  isOnBoard(state.tools, block) &&
  !isWrittenOn(board, block) &&
  chance(rng, BALANCE.writtenElsewhere.skipChance);

/** 詰まりを出した。前に「順調」としたことは打ち消す */
export function speakUp(block: Block): void {
  block.told = true;
  block.unsaid = false;
}

/** 詰まりを出せなかった。どこかの場でもう伝えてあるなら、言い出せなかったことにはならない */
export function keepIn(block: Block): void {
  if (!block.told) block.unsaid = true;
}

/**
 * 「順調」とした。気づいている詰まりがあれば、伏せたことになり、今日はもう「止まり」と書かない。
 * 詰まりがないときの正直な「順調」は、同じ日にあとから起きた詰まりを書く妨げにならない
 */
export function sayOk(hour: Hour, member: MemberId): void {
  const block = noticedBlockOf(hour.state, member);
  if (!block) return;
  keepIn(block);
  hour.keptQuiet.add(member);
}
